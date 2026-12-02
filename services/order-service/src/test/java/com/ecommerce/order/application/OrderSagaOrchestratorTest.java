package com.ecommerce.order.application;

import static com.ecommerce.order.support.StatusHistoryQueries.historyOf;
import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyLong;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.doAnswer;
import static org.mockito.Mockito.reset;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

import com.ecommerce.contracts.catalog.v1.GetProductResponse;
import com.ecommerce.contracts.catalog.v1.ProductVariant;
import com.ecommerce.contracts.common.v1.Money;
import com.ecommerce.contracts.order.v1.CreateOrderRequest;
import com.ecommerce.contracts.order.v1.CreateOrderResponse;
import com.ecommerce.contracts.order.v1.OrderItem;
import com.ecommerce.contracts.order.v1.ShippingAddressSnapshot;
import com.ecommerce.order.common.DomainException;
import com.ecommerce.order.domain.OrderStatus;
import com.ecommerce.order.domain.PaymentStatus;
import com.ecommerce.order.integration.AuthorizationGrpcAdapter;
import com.ecommerce.order.integration.CatalogGrpcAdapter;
import com.ecommerce.order.integration.InventoryGrpcAdapter;
import com.ecommerce.order.integration.PaymentGrpcAdapter;
import com.ecommerce.order.persistence.OrderEntity;
import com.ecommerce.order.persistence.OrderRepository;
import com.ecommerce.order.support.PostgresRabbitIntegrationTestSupport;
import io.grpc.Status;
import java.sql.Timestamp;
import java.time.Instant;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.transaction.support.TransactionSynchronizationManager;

class OrderSagaOrchestratorTest extends PostgresRabbitIntegrationTestSupport {

    @Autowired
    OrderSagaOrchestrator orchestrator;

    @Autowired
    OrderRepository orderRepository;

    @Autowired
    CodAutoConfirmScheduler codAutoConfirmScheduler;

    @Autowired
    JdbcTemplate jdbcTemplate;

    @MockitoBean
    AuthorizationGrpcAdapter authorizationAdapter;

    @MockitoBean
    CatalogGrpcAdapter catalogAdapter;

    @MockitoBean
    InventoryGrpcAdapter inventoryAdapter;

    @MockitoBean
    PaymentGrpcAdapter paymentAdapter;

    @BeforeEach
    void resetState() {
        jdbcTemplate.execute("TRUNCATE TABLE order_items, orders, idempotency_records, outbox_events, processed_events CASCADE");
        reset(authorizationAdapter, catalogAdapter, inventoryAdapter, paymentAdapter);
        when(authorizationAdapter.hasPermission(any(UUID.class), eq("order.create"))).thenReturn(true);
    }

    @Test
    void duplicateSkuIdRejectsBeforeDownstreamCallsAndDatabaseWrites() {
        UUID userId = UUID.randomUUID();
        CreateOrderRequest req = buildRequest(userId, "idem-dup-sku", "COD", "p-dup", "p-dup-v1", "Phone", "Black", 200_000L, 1L)
                .toBuilder()
                .addItems(OrderItem.newBuilder()
                        .setCartItemId("ci-p-dup-v1-2")
                        .setProductId("p-dup")
                        .setSkuId(" p-dup-v1 ")
                        .setQuantity(2)
                        .setExpectedName("Phone")
                        .setVariantLabel("Black")
                        .setExpectedProductVersion(1L)
                        .setUnitPrice(Money.newBuilder().setCurrency("VND").setAmountMinor(200_000L).build())
                        .build())
                .build();

        assertThatThrownBy(() -> orchestrator.createOrder(req))
                .isInstanceOf(DomainException.class)
                .satisfies(ex -> {
                    DomainException de = (DomainException) ex;
                    assertThat(de.grpcCode()).isEqualTo(Status.Code.INVALID_ARGUMENT);
                    assertThat(de.reason()).isEqualTo("INVALID_PARAMETER");
                    assertThat(de.getMessage()).contains("p-dup-v1");
                });

        verifyNoInteractions(authorizationAdapter, catalogAdapter, inventoryAdapter, paymentAdapter);
        assertThat(jdbcTemplate.queryForObject("SELECT COUNT(*) FROM orders", Integer.class)).isZero();
        assertThat(jdbcTemplate.queryForObject("SELECT COUNT(*) FROM idempotency_records", Integer.class)).isZero();
    }

    @Test
    void snapshotMismatchVariantsRejectBeforeTx1WithZeroDatabaseWrites() {
        UUID userId = UUID.randomUUID();
        when(catalogAdapter.getProduct("p-price")).thenReturn(Optional.of(sampleCatalogProduct("p-price", "p-price-v1", "Phone X", "Black", 220_000L, 2L, false)));

        CreateOrderRequest req = buildRequest(userId, "idem-snap-1", "COD", "p-price", "p-price-v1", "Phone X", "Black", 200_000L, 1L);

        assertThatThrownBy(() -> orchestrator.createOrder(req))
                .isInstanceOf(DomainException.class)
                .satisfies(ex -> {
                    DomainException de = (DomainException) ex;
                    assertThat(de.reason()).isEqualTo("PRODUCT_SNAPSHOT_MISMATCH");
                    assertThat(de.metadata()).containsKey("p-price-v1");
                    assertThat(de.metadata().get("p-price-v1")).contains("[PRICE_CHANGED]");
                });

        Integer orderCount = jdbcTemplate.queryForObject("SELECT COUNT(*) FROM orders", Integer.class);
        Integer idemCount = jdbcTemplate.queryForObject("SELECT COUNT(*) FROM idempotency_records", Integer.class);
        assertThat(orderCount).isZero();
        assertThat(idemCount).isZero();
    }

    @Test
    void codHappyPathWaitsForConfirmationAndPublishesOrderPlaced() {
        UUID userId = UUID.randomUUID();
        when(catalogAdapter.getProduct("p-cod")).thenReturn(Optional.of(sampleCatalogProduct("p-cod", "p-cod-v1", "Headset", "White", 200_000L, 1L, false)));
        doAnswer(inv -> {
            assertThat(TransactionSynchronizationManager.isActualTransactionActive()).isFalse();
            return null;
        }).when(inventoryAdapter).reserveStock(any(UUID.class), any(), any());

        CreateOrderRequest req = buildRequest(userId, "idem-cod-1", "COD", "p-cod", "p-cod-v1", "Headset", "White", 200_000L, 1L);
        Instant before = Instant.now();
        CreateOrderResponse resp = orchestrator.createOrder(req);

        assertThat(resp.getStatus()).isEqualTo("PENDING_CONFIRMATION");
        assertThat(resp.getOrder().getPaymentStatus()).isEqualTo("UNPAID");
        assertThat(resp.getOrder().getSubtotal().getAmountMinor()).isEqualTo(200_000L);
        assertThat(resp.getOrder().getShippingFee().getAmountMinor()).isEqualTo(25_000L);
        assertThat(resp.getOrder().getTotalAmount().getAmountMinor()).isEqualTo(225_000L);
        assertThat(Instant.parse(resp.getOrder().getAutoConfirmAt()))
                .isBetween(before.plusSeconds(55), Instant.now().plusSeconds(65));

        List<String> routingKeys = jdbcTemplate.queryForList(
                "SELECT routing_key FROM outbox_events WHERE aggregate_id = ?",
                String.class,
                resp.getOrderId());
        assertThat(routingKeys).containsExactly("order.placed");
        assertThat(historyOf(jdbcTemplate, UUID.fromString(resp.getOrderId())))
                .containsExactly("->PENDING_STOCK:CUSTOMER", "PENDING_STOCK>PENDING_CONFIRMATION:SYSTEM");
    }

    @Test
    void createOrderSnapshotsVariantImageUrlWhenPresentAndFallsBackToProductCover() {
        UUID userId = UUID.randomUUID();
        GetProductResponse product = GetProductResponse.newBuilder()
                .setId("p-img")
                .setName("Nova Phone")
                .setBrand("Nova")
                .setCategoryName("Phones")
                .setDeleted(false)
                .setVersion(1L)
                .addImages("https://cdn.example/cover.webp")
                .addImages("https://cdn.example/titan.webp")
                .setPrice(Money.newBuilder().setCurrency("VND").setAmountMinor(200_000L).build())
                .addVariants(ProductVariant.newBuilder()
                        .setSkuId("p-img-v1")
                        .setLabel("Titan")
                        .setPrice(Money.newBuilder().setCurrency("VND").setAmountMinor(200_000L).build())
                        .setImageUrl("https://cdn.example/titan.webp")
                        .build())
                .addVariants(ProductVariant.newBuilder()
                        .setSkuId("p-img-v2")
                        .setLabel("Standard")
                        .setPrice(Money.newBuilder().setCurrency("VND").setAmountMinor(200_000L).build())
                        .setImageUrl("")
                        .build())
                .build();
        when(catalogAdapter.getProduct("p-img")).thenReturn(Optional.of(product));

        CreateOrderRequest reqWithVariantImage = buildRequest(
                userId, "idem-var-img-1", "COD", "p-img", "p-img-v1", "Nova Phone", "Titan", 200_000L, 1L);
        CreateOrderResponse resp1 = orchestrator.createOrder(reqWithVariantImage);
        assertThat(resp1.getOrder().getItems(0).getImageUrl()).isEqualTo("https://cdn.example/titan.webp");

        CreateOrderRequest reqFallback = buildRequest(
                userId, "idem-var-img-2", "COD", "p-img", "p-img-v2", "Nova Phone", "Standard", 200_000L, 1L);
        CreateOrderResponse resp2 = orchestrator.createOrder(reqFallback);
        assertThat(resp2.getOrder().getItems(0).getImageUrl()).isEqualTo("https://cdn.example/cover.webp");
    }

    @Test
    void codReplayAfterAutoConfirmReturnsOriginalResponse() {
        UUID userId = UUID.randomUUID();
        when(catalogAdapter.getProduct("p-cod")).thenReturn(Optional.of(sampleCatalogProduct("p-cod", "p-cod-v1", "Headset", "White", 200_000L, 1L, false)));
        CreateOrderRequest req = buildRequest(userId, "idem-cod-replay", "COD", "p-cod", "p-cod-v1", "Headset", "White", 200_000L, 1L);

        CreateOrderResponse first = orchestrator.createOrder(req);
        jdbcTemplate.update("UPDATE orders SET auto_confirm_at = ? WHERE id = ?::uuid",
                Timestamp.from(Instant.now().minusSeconds(5)), first.getOrderId());
        codAutoConfirmScheduler.confirmDueOrders();
        assertThat(orderRepository.findById(UUID.fromString(first.getOrderId())).orElseThrow().getStatus())
                .isEqualTo(OrderStatus.CONFIRMED);

        CreateOrderResponse replay = orchestrator.createOrder(req);

        assertThat(replay.getOrderId()).isEqualTo(first.getOrderId());
        assertThat(replay.getStatus()).isEqualTo("PENDING_CONFIRMATION");
        assertThat(jdbcTemplate.queryForObject("SELECT COUNT(*) FROM orders", Integer.class)).isEqualTo(1);
    }

    @Test
    void inventoryInsufficientCancelsWithoutOutboxWhereasTimeoutEmitsReleaseCompensation() {
        UUID userId = UUID.randomUUID();
        when(catalogAdapter.getProduct("p-inv")).thenReturn(Optional.of(sampleCatalogProduct("p-inv", "p-inv-v1", "Item", "Std", 300_000L, 1L, false)));

        doAnswer(inv -> {
            throw new DomainException(Status.Code.FAILED_PRECONDITION, "INVENTORY_INSUFFICIENT", "Out of stock");
        }).when(inventoryAdapter).reserveStock(any(UUID.class), any(), any());

        assertThatThrownBy(() -> orchestrator.createOrder(
                buildRequest(userId, "idem-inv-insuff", "COD", "p-inv", "p-inv-v1", "Item", "Std", 300_000L, 1L)))
                .isInstanceOf(DomainException.class)
                .extracting(e -> ((DomainException) e).reason())
                .isEqualTo("INVENTORY_INSUFFICIENT");

        Integer compOutbox1 = jdbcTemplate.queryForObject("SELECT COUNT(*) FROM outbox_events", Integer.class);
        assertThat(compOutbox1).isZero();
        UUID insufficientOrderId = orderRepository.findAll().stream()
                .filter(o -> "idem-inv-insuff".equals(o.getIdempotencyKey()))
                .findFirst()
                .orElseThrow()
                .getId();
        assertThat(historyOf(jdbcTemplate, insufficientOrderId))
                .containsExactly("->PENDING_STOCK:CUSTOMER", "PENDING_STOCK>CANCELLED:SYSTEM");

        reset(inventoryAdapter);
        doAnswer(inv -> {
            throw new DomainException(Status.Code.UNAVAILABLE, "INVENTORY_UNAVAILABLE", "ReserveStock deadline exceeded");
        }).when(inventoryAdapter).reserveStock(any(UUID.class), any(), any());

        assertThatThrownBy(() -> orchestrator.createOrder(
                buildRequest(userId, "idem-inv-timeout", "COD", "p-inv", "p-inv-v1", "Item", "Std", 300_000L, 1L)))
                .isInstanceOf(DomainException.class)
                .extracting(e -> ((DomainException) e).reason())
                .isEqualTo("INVENTORY_UNAVAILABLE");

        Integer releaseCount = jdbcTemplate.queryForObject(
                "SELECT COUNT(*) FROM outbox_events WHERE routing_key = 'order.reservation.release_requested'",
                Integer.class);
        assertThat(releaseCount).isEqualTo(1);
    }

    @Test
    void momoSessionSuccessAndTimeoutAndMidFlightCancelGuard() {
        UUID userId = UUID.randomUUID();
        when(catalogAdapter.getProduct("p-momo")).thenReturn(Optional.of(sampleCatalogProduct("p-momo", "p-momo-v1", "Laptop", "Silver", 500_000L, 1L, false)));

        when(paymentAdapter.createPaymentSession(any(UUID.class), anyString(), eq(userId), eq(500_000L), any()))
                .thenReturn("https://momo.test/pay/ok-1");

        CreateOrderResponse momoOk = orchestrator.createOrder(
                buildRequest(userId, "idem-momo-ok", "MOMO", "p-momo", "p-momo-v1", "Laptop", "Silver", 500_000L, 1L));
        assertThat(momoOk.getStatus()).isEqualTo("PENDING_PAYMENT");
        assertThat(momoOk.getPayUrl()).isEqualTo("https://momo.test/pay/ok-1");
        assertThat(historyOf(jdbcTemplate, UUID.fromString(momoOk.getOrderId())))
                .containsExactly("->PENDING_STOCK:CUSTOMER", "PENDING_STOCK>PENDING_PAYMENT:SYSTEM");
        List<String> momoOkRoutingKeys = jdbcTemplate.queryForList(
                "SELECT routing_key FROM outbox_events WHERE aggregate_id = ?",
                String.class,
                momoOk.getOrderId());
        assertThat(momoOkRoutingKeys).containsExactly("order.placed");
        String momoOkPayload = jdbcTemplate.queryForObject(
                "SELECT payload::text FROM outbox_events WHERE aggregate_id = ? AND routing_key = 'order.placed'",
                String.class,
                momoOk.getOrderId());
        assertThat(momoOkPayload)
                .contains("\"OrderPlaced\"")
                .contains(momoOk.getOrderId())
                .contains(userId.toString())
                .contains("ci-p-momo-v1")
                .contains("p-momo-v1");

        // Timeout on CreatePaymentSession emits BOTH release stock and cancel payment, and never OrderPlaced
        reset(paymentAdapter);
        when(paymentAdapter.createPaymentSession(any(UUID.class), anyString(), eq(userId), anyLong(), any()))
                .thenThrow(new DomainException(Status.Code.UNAVAILABLE, "PAYMENT_GATEWAY_UNAVAILABLE", "MoMo timeout"));

        assertThatThrownBy(() -> orchestrator.createOrder(
                buildRequest(userId, "idem-momo-timeout", "MOMO", "p-momo", "p-momo-v1", "Laptop", "Silver", 500_000L, 1L)))
                .isInstanceOf(DomainException.class)
                .extracting(e -> ((DomainException) e).reason())
                .isEqualTo("PAYMENT_GATEWAY_UNAVAILABLE");

        UUID timeoutOrderId = orderRepository.findAll().stream()
                .filter(o -> "idem-momo-timeout".equals(o.getIdempotencyKey()))
                .findFirst()
                .orElseThrow()
                .getId();
        List<String> timeoutRoutingKeys = jdbcTemplate.queryForList(
                "SELECT routing_key FROM outbox_events WHERE aggregate_id = ? ORDER BY routing_key ASC",
                String.class,
                timeoutOrderId.toString());
        assertThat(timeoutRoutingKeys)
                .containsExactly("order.payment.cancel_requested", "order.reservation.release_requested");

        // Mid-flight cancel guard: if order becomes CANCELLED while CreatePaymentSession is in flight, payUrl is NOT saved or returned
        reset(paymentAdapter);
        when(paymentAdapter.createPaymentSession(any(UUID.class), anyString(), eq(userId), anyLong(), any()))
                .thenAnswer(inv -> {
                    UUID oid = inv.getArgument(0);
                    jdbcTemplate.update("UPDATE orders SET status = 'CANCELLED', cancel_reason = 'RECONCILE_STALE' WHERE id = ?", oid);
                    return "https://momo.test/pay/should-not-leak";
                });

        assertThatThrownBy(() -> orchestrator.createOrder(
                buildRequest(userId, "idem-momo-midcancel", "MOMO", "p-momo", "p-momo-v1", "Laptop", "Silver", 500_000L, 1L)))
                .isInstanceOf(DomainException.class);

        OrderEntity midOrder = orderRepository.findAll().stream()
                .filter(o -> "idem-momo-midcancel".equals(o.getIdempotencyKey()))
                .findFirst()
                .orElseThrow();
        assertThat(midOrder.getStatus()).isEqualTo(OrderStatus.CANCELLED);
        assertThat(midOrder.getPayUrl()).isEmpty();
        assertThat(midOrder.getPaymentStatus()).isNotEqualTo(PaymentStatus.PAID);
        List<String> midCancelRoutingKeys = jdbcTemplate.queryForList(
                "SELECT routing_key FROM outbox_events WHERE aggregate_id = ? ORDER BY routing_key ASC",
                String.class,
                midOrder.getId().toString());
        assertThat(midCancelRoutingKeys).containsExactly("order.payment.cancel_requested");
    }

    @Test
    void createOrderCapturesRichProductSnapshotIntoOrderItem() {
        UUID userId = UUID.randomUUID();
        GetProductResponse liveProduct = GetProductResponse.newBuilder()
                .setId("p-rich")
                .setName("Nova X15 Pro")
                .setShortDescription("Flagship 5G AMOLED")
                .setDescription("Chi tiet san pham day du")
                .addDetails("Man hinh 120Hz")
                .addDetails("Pin 5000mAh")
                .addImages("https://cdn.example/gallery-1.png")
                .addImages("https://cdn.example/variant-black.png")
                .addImages("https://cdn.example/gallery-2.png")
                .addVideos("https://cdn.example/review.mp4")
                .setBrand("Nova")
                .setCategoryName("Dien thoai")
                .setVersion(4L)
                .setPrice(Money.newBuilder().setCurrency("VND").setAmountMinor(19_000_000L).build())
                .setOriginalPrice(Money.newBuilder().setCurrency("VND").setAmountMinor(23_000_000L).build())
                .addVariants(ProductVariant.newBuilder()
                        .setSkuId("p-rich-v1")
                        .setLabel("Den 256GB")
                        .setImageUrl("https://cdn.example/variant-black.png")
                        .setPrice(Money.newBuilder().setCurrency("VND").setAmountMinor(18_990_000L).build())
                        .setOriginalPrice(Money.newBuilder().setCurrency("VND").setAmountMinor(21_990_000L).build())
                        .build())
                .build();
        when(catalogAdapter.getProduct("p-rich")).thenReturn(Optional.of(liveProduct));

        CreateOrderRequest req = buildRequest(userId, "idem-rich-1", "COD", "p-rich", "p-rich-v1", "Nova X15 Pro", "Den 256GB", 18_990_000L, 4L);
        CreateOrderResponse resp = orchestrator.createOrder(req);

        assertThat(resp.getOrder().getItemsCount()).isEqualTo(1);
        assertThat(resp.getOrder().getItems(0).getItemId()).isNotBlank();
        assertThat(resp.getOrder().getItems(0).hasProductSnapshot()).isFalse();

        OrderEntity persisted = orderRepository.findById(UUID.fromString(resp.getOrderId())).orElseThrow();
        String snapshotJson = persisted.getItems().getFirst().getProductSnapshotJson();
        assertThat(snapshotJson).isNotBlank();
        var mappedSingle = OrderProtoMapper.toOrderDetail(persisted, List.of());
        var snap = mappedSingle.getItems(0).getProductSnapshot();
        assertThat(snap.getShortDescription()).isEqualTo("Flagship 5G AMOLED");
        assertThat(snap.getDescription()).isEqualTo("Chi tiet san pham day du");
        assertThat(snap.getDetailsList()).containsExactly("Man hinh 120Hz", "Pin 5000mAh");
        assertThat(snap.getImagesList()).containsExactly(
                "https://cdn.example/variant-black.png",
                "https://cdn.example/gallery-1.png",
                "https://cdn.example/gallery-2.png");
        assertThat(snap.getVideosList()).containsExactly("https://cdn.example/review.mp4");
        assertThat(snap.getOriginalPrice().getAmountMinor()).isEqualTo(21_990_000L);
    }

    private static GetProductResponse sampleCatalogProduct(
            String productId,
            String skuId,
            String name,
            String variantLabel,
            long priceMinor,
            long version,
            boolean deleted) {
        return GetProductResponse.newBuilder()
                .setId(productId)
                .setName(name)
                .setBrand("Brand")
                .setCategoryName("Category")
                .setDeleted(deleted)
                .setVersion(version)
                .setPrice(Money.newBuilder().setCurrency("VND").setAmountMinor(priceMinor).build())
                .addVariants(ProductVariant.newBuilder()
                        .setSkuId(skuId)
                        .setLabel(variantLabel)
                        .setPrice(Money.newBuilder().setCurrency("VND").setAmountMinor(priceMinor).build())
                        .build())
                .build();
    }

    private static CreateOrderRequest buildRequest(
            UUID userId,
            String idemKey,
            String method,
            String productId,
            String skuId,
            String expectedName,
            String variantLabel,
            long unitPriceMinor,
            long expectedVersion) {
        return CreateOrderRequest.newBuilder()
                .setUserId(userId.toString())
                .setIdempotencyKey(idemKey)
                .setPaymentMethod(method)
                .setShippingAddress(ShippingAddressSnapshot.newBuilder()
                        .setRecipientName("Tran Thi B")
                        .setPhone("0912345678")
                        .setProvinceCode("01")
                        .setProvinceName("Ha Noi")
                        .setWardCode("00001")
                        .setWardName("Phuong Phuc Xa")
                        .setAddressLine("10 Nguyen Trai")
                        .build())
                .addItems(OrderItem.newBuilder()
                        .setCartItemId("ci-" + skuId)
                        .setProductId(productId)
                        .setSkuId(skuId)
                        .setQuantity(1)
                        .setExpectedName(expectedName)
                        .setVariantLabel(variantLabel)
                        .setExpectedProductVersion(expectedVersion)
                        .setUnitPrice(Money.newBuilder().setCurrency("VND").setAmountMinor(unitPriceMinor).build())
                        .build())
                .build();
    }
}
