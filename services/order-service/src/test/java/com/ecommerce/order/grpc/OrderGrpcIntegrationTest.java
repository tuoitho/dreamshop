package com.ecommerce.order.grpc;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyLong;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.reset;
import static org.mockito.Mockito.when;

import com.ecommerce.contracts.catalog.v1.GetProductResponse;
import com.ecommerce.contracts.catalog.v1.ProductVariant;
import com.ecommerce.contracts.common.v1.Money;
import com.ecommerce.contracts.order.v1.AdminGetOrderRequest;
import com.ecommerce.contracts.order.v1.AdminRetryRefundRequest;
import com.ecommerce.contracts.order.v1.AdminRetryRefundResponse;
import com.ecommerce.contracts.order.v1.CreateOrderRequest;
import com.ecommerce.contracts.order.v1.CreateOrderResponse;
import com.ecommerce.contracts.order.v1.GetOrderRequest;
import com.ecommerce.contracts.order.v1.ListOrdersRequest;
import com.ecommerce.contracts.order.v1.ListOrdersResponse;
import com.ecommerce.contracts.order.v1.OrderItem;
import com.ecommerce.contracts.order.v1.OrderServiceGrpc;
import com.ecommerce.contracts.order.v1.ShippingAddressSnapshot;
import com.ecommerce.order.config.RabbitMqConfig;
import com.ecommerce.order.domain.OrderStatus;
import com.ecommerce.order.domain.PaymentMethod;
import com.ecommerce.order.domain.PaymentStatus;
import com.ecommerce.order.integration.AuthorizationGrpcAdapter;
import com.ecommerce.order.integration.CatalogGrpcAdapter;
import com.ecommerce.order.integration.InventoryGrpcAdapter;
import com.ecommerce.order.integration.PaymentGrpcAdapter;
import com.ecommerce.order.persistence.OrderRepository;
import com.ecommerce.order.support.OrderFixtures;
import com.ecommerce.order.support.PostgresRabbitIntegrationTestSupport;
import com.google.rpc.ErrorInfo;
import io.grpc.ManagedChannel;
import io.grpc.ManagedChannelBuilder;
import io.grpc.StatusRuntimeException;
import io.grpc.protobuf.StatusProto;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.time.Instant;
import java.util.Optional;
import java.util.UUID;
import java.util.concurrent.TimeUnit;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.amqp.core.BindingBuilder;
import org.springframework.amqp.core.Message;
import org.springframework.amqp.core.MessageProperties;
import org.springframework.amqp.core.Queue;
import org.springframework.amqp.core.TopicExchange;
import org.springframework.amqp.rabbit.core.RabbitAdmin;
import org.springframework.amqp.rabbit.core.RabbitTemplate;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.bean.override.mockito.MockitoBean;

class OrderGrpcIntegrationTest extends PostgresRabbitIntegrationTestSupport {

    @Autowired
    GrpcServerLifecycle grpcLifecycle;

    @Autowired
    RabbitTemplate rabbitTemplate;

    @Autowired
    RabbitAdmin rabbitAdmin;

    @Autowired
    JdbcTemplate jdbcTemplate;

    @Autowired
    OrderRepository orderRepository;

    @MockitoBean
    AuthorizationGrpcAdapter authorizationAdapter;

    @MockitoBean
    CatalogGrpcAdapter catalogAdapter;

    @MockitoBean
    InventoryGrpcAdapter inventoryAdapter;

    @MockitoBean
    PaymentGrpcAdapter paymentAdapter;

    private ManagedChannel channel;

    @BeforeEach
    void setUp() {
        jdbcTemplate.execute("TRUNCATE TABLE order_items, orders, idempotency_records, outbox_events, processed_events CASCADE");
        reset(authorizationAdapter, catalogAdapter, inventoryAdapter, paymentAdapter);
        when(authorizationAdapter.hasPermission(any(UUID.class), anyString())).thenReturn(true);
        channel = ManagedChannelBuilder.forAddress("127.0.0.1", grpcLifecycle.localPort())
                .usePlaintext()
                .build();
    }

    @AfterEach
    void tearDown() throws InterruptedException {
        if (channel != null) {
            channel.shutdownNow();
            channel.awaitTermination(5, TimeUnit.SECONDS);
        }
    }

    @Test
    void adminGetOrderWithoutPermissionReturnsPermissionDeniedWithReason() {
        reset(authorizationAdapter);
        when(authorizationAdapter.hasPermission(any(UUID.class), anyString())).thenReturn(false);
        OrderServiceGrpc.OrderServiceBlockingStub stub = OrderServiceGrpc.newBlockingStub(channel);

        StatusRuntimeException ex = org.junit.jupiter.api.Assertions.assertThrows(
                StatusRuntimeException.class,
                () -> stub.adminGetOrder(AdminGetOrderRequest.newBuilder()
                        .setUserId(UUID.randomUUID().toString())
                        .setOrderId(UUID.randomUUID().toString())
                        .build()));

        assertThat(ex.getStatus().getCode()).isEqualTo(io.grpc.Status.Code.PERMISSION_DENIED);
        com.google.rpc.Status details = StatusProto.fromThrowable(ex);
        assertThat(details).isNotNull();
        assertThat(details.getDetailsList())
                .anySatisfy(any -> assertThat(any.unpack(ErrorInfo.class).getReason()).isEqualTo("ORDER_PERMISSION_DENIED"));
    }

    @Test
    void endToEndMomoOrderReceivesPaymentSucceededEventAndPublishesOrderConfirmedViaOutbox() throws Exception {
        UUID userId = UUID.randomUUID();
        when(catalogAdapter.getProduct("p-e2e")).thenReturn(Optional.of(GetProductResponse.newBuilder()
                .setId("p-e2e")
                .setName("Smartwatch")
                .setBrand("Garmin")
                .setCategoryName("Wearables")
                .setVersion(5L)
                .setPrice(Money.newBuilder().setCurrency("VND").setAmountMinor(400_000L).build())
                .addVariants(ProductVariant.newBuilder()
                        .setSkuId("p-e2e-v1")
                        .setLabel("42mm")
                        .setPrice(Money.newBuilder().setCurrency("VND").setAmountMinor(400_000L).build())
                        .build())
                .build()));
        when(paymentAdapter.createPaymentSession(any(UUID.class), anyString(), eq(userId), anyLong(), any()))
                .thenReturn("https://momo.test/pay/e2e");

        // Not auto-delete: each timed-out receive() cancels its consumer, which would drop an auto-delete queue.
        TopicExchange eventsExchange = new TopicExchange(RabbitMqConfig.EXCHANGE_NAME, true, false);
        Queue probePlacedQueue = new Queue("probe.order.placed." + UUID.randomUUID(), false, false, false);
        rabbitAdmin.declareQueue(probePlacedQueue);
        rabbitAdmin.declareBinding(BindingBuilder.bind(probePlacedQueue)
                .to(eventsExchange)
                .with("order.placed"));

        Queue probeQueue = new Queue("probe.order.confirmed." + UUID.randomUUID(), false, false, false);
        rabbitAdmin.declareQueue(probeQueue);
        rabbitAdmin.declareBinding(BindingBuilder.bind(probeQueue)
                .to(eventsExchange)
                .with("order.confirmed"));

        OrderServiceGrpc.OrderServiceBlockingStub stub = OrderServiceGrpc.newBlockingStub(channel);
        CreateOrderResponse created = stub.createOrder(CreateOrderRequest.newBuilder()
                .setUserId(userId.toString())
                .setIdempotencyKey("idem-e2e-1")
                .setPaymentMethod("MOMO")
                .setShippingAddress(ShippingAddressSnapshot.newBuilder()
                        .setRecipientName("Pham D")
                        .setPhone("0933445566")
                        .setProvinceCode("79")
                        .setProvinceName("HCM")
                        .setWardCode("26734")
                        .setWardName("Ben Nghe")
                        .setAddressLine("99 Nguyen Hue")
                        .build())
                .addItems(OrderItem.newBuilder()
                        .setCartItemId("ci-e2e-1")
                        .setProductId("p-e2e")
                        .setSkuId("p-e2e-v1")
                        .setQuantity(1)
                        .setExpectedName("Smartwatch")
                        .setVariantLabel("42mm")
                        .setExpectedProductVersion(5L)
                        .setUnitPrice(Money.newBuilder().setCurrency("VND").setAmountMinor(400_000L).build())
                        .build())
                .build());

        assertThat(created.getStatus()).isEqualTo("PENDING_PAYMENT");
        assertThat(created.getPayUrl()).isEqualTo("https://momo.test/pay/e2e");

        Message placedMsg = null;
        Instant placedDeadline = Instant.now().plus(Duration.ofSeconds(8));
        while (Instant.now().isBefore(placedDeadline) && placedMsg == null) {
            placedMsg = rabbitTemplate.receive(probePlacedQueue.getName(), 250);
        }
        assertThat(placedMsg).isNotNull();
        String placedBody = new String(placedMsg.getBody(), StandardCharsets.UTF_8);
        assertThat(placedBody).contains("\"OrderPlaced\"").contains(created.getOrderId()).contains("ci-e2e-1");

        // Publish payment.succeeded to RabbitMQ -> PaymentEventConsumer -> OutboxRelayScheduler -> order.confirmed
        String payload = """
                {
                  "eventId": "evt-e2e-pay-1",
                  "eventType": "PaymentSucceeded",
                  "eventVersion": 1,
                  "aggregateId": "%s",
                  "correlationId": "trace-e2e",
                  "data": {
                    "orderId": "%s",
                    "momoTransId": "momo-e2e-99",
                    "amountMinor": 400000
                  }
                }
                """.formatted(created.getOrderId(), created.getOrderId());
        MessageProperties props = new MessageProperties();
        props.setContentType(MessageProperties.CONTENT_TYPE_JSON);
        rabbitTemplate.send(
                RabbitMqConfig.EXCHANGE_NAME,
                "payment.succeeded",
                new Message(payload.getBytes(StandardCharsets.UTF_8), props));

        Message confirmedMsg = null;
        Instant deadline = Instant.now().plus(Duration.ofSeconds(8));
        while (Instant.now().isBefore(deadline) && confirmedMsg == null) {
            confirmedMsg = rabbitTemplate.receive(probeQueue.getName(), 250);
        }
        assertThat(confirmedMsg).isNotNull();
        String body = new String(confirmedMsg.getBody(), StandardCharsets.UTF_8);
        assertThat(body).contains("\"OrderConfirmed\"").contains(created.getOrderId());

        var fetched = stub.getOrder(GetOrderRequest.newBuilder()
                .setUserId(userId.toString())
                .setOrderId(created.getOrderId())
                .build());
        assertThat(fetched.getOrder().getStatus()).isEqualTo("CONFIRMED");
        assertThat(fetched.getOrder().getPaymentStatus()).isEqualTo("PAID");

        ListOrdersResponse listed = stub.listOrders(ListOrdersRequest.newBuilder()
                .setUserId(userId.toString())
                .setPage(1)
                .setPageSize(10)
                .build());
        assertThat(listed.getTotalItems()).isEqualTo(1L);
        assertThat(listed.getItems(0).getOrderId()).isEqualTo(created.getOrderId());
    }

    @Test
    void adminRetryRefundOverGrpcUpdatesOrderToRefunded() {
        UUID adminId = UUID.randomUUID();
        UUID orderId = OrderFixtures.seedOrder(
                orderRepository,
                UUID.randomUUID(),
                "ORD-20261125-GRPC-RF",
                OrderStatus.CANCELLED,
                PaymentMethod.MOMO,
                PaymentStatus.REFUND_FAILED);
        when(paymentAdapter.retryRefund(eq(orderId), eq("Admin gRPC retry")))
                .thenReturn(new PaymentGrpcAdapter.RetryRefundOutcome("REFUNDED", "momo-grpc-ref-1", "Successful."));

        OrderServiceGrpc.OrderServiceBlockingStub stub = OrderServiceGrpc.newBlockingStub(channel);
        AdminRetryRefundResponse resp = stub.adminRetryRefund(AdminRetryRefundRequest.newBuilder()
                .setUserId(adminId.toString())
                .setOrderId(orderId.toString())
                .setReason("Admin gRPC retry")
                .build());

        assertThat(resp.getOrder().getPaymentStatus()).isEqualTo("REFUNDED");
        assertThat(resp.getOrder().getRefundTransId()).isEqualTo("momo-grpc-ref-1");
        assertThat(resp.getOrder().getRefundActorType()).isEqualTo("ADMIN");
        assertThat(resp.getOrder().getRefundReason()).isEqualTo("Admin gRPC retry");
    }

    @Test
    void listOrdersFiltersByProductNameVariantOrderCodeWithoutDuplicatesAndReturnsStatusCounts() {
        UUID userA = UUID.randomUUID();
        UUID userB = UUID.randomUUID();

        // Order 1 (CONFIRMED): 2 items both matching "Nova X15" -> must not duplicate order row.
        com.ecommerce.order.persistence.OrderEntity multiItemOrder = com.ecommerce.order.persistence.OrderEntity.builder()
                .id(UUID.randomUUID())
                .orderCode("ORD-20261202-MULTI1")
                .userId(userA)
                .idempotencyKey("idem-multi-1")
                .status(OrderStatus.CONFIRMED)
                .paymentMethod(PaymentMethod.COD)
                .paymentStatus(PaymentStatus.UNPAID)
                .recipientName("Customer A")
                .recipientPhone("0901111111")
                .provinceCode("79")
                .provinceName("HCM")
                .wardCode("26734")
                .wardName("Ben Nghe")
                .addressLine("1 Le Loi")
                .subtotalMinor(200_000L)
                .shippingFeeMinor(0L)
                .totalAmountMinor(200_000L)
                .createdAt(Instant.parse("2026-12-02T03:00:00Z"))
                .updatedAt(Instant.parse("2026-12-02T03:00:00Z"))
                .build();
        multiItemOrder.addItem(com.ecommerce.order.persistence.OrderItemEntity.builder()
                .id(UUID.randomUUID())
                .productId("p-nova")
                .skuId("nova-black-256")
                .productVersion(2L)
                .productName("Nova X15 Pro")
                .brand("Nova")
                .categoryName("Dien thoai")
                .variantLabel("Den 256GB")
                .unitPriceMinor(100_000L)
                .quantity(1)
                .lineTotalMinor(100_000L)
                .productSnapshotJson("{\"shortDescription\":\"Flagship\",\"description\":\"Chi tiet\",\"details\":[\"120Hz\"],\"images\":[\"https://cdn.example/1.png\"]}")
                .build());
        multiItemOrder.addItem(com.ecommerce.order.persistence.OrderItemEntity.builder()
                .id(UUID.randomUUID())
                .productId("p-nova-case")
                .skuId("nova-case-clear")
                .productVersion(1L)
                .productName("Op lung Nova X15")
                .brand("Nova")
                .categoryName("Phu kien")
                .variantLabel("Trong suot")
                .unitPriceMinor(100_000L)
                .quantity(1)
                .lineTotalMinor(100_000L)
                .build());
        orderRepository.saveAndFlush(multiItemOrder);

        // Order 2 (DELIVERED): different product for userA.
        com.ecommerce.order.persistence.OrderEntity deliveredOrder = com.ecommerce.order.persistence.OrderEntity.builder()
                .id(UUID.randomUUID())
                .orderCode("ORD-20261202-DLVR02")
                .userId(userA)
                .idempotencyKey("idem-dlvr-2")
                .status(OrderStatus.DELIVERED)
                .paymentMethod(PaymentMethod.COD)
                .paymentStatus(PaymentStatus.PAID)
                .recipientName("Customer A")
                .recipientPhone("0901111111")
                .provinceCode("79")
                .provinceName("HCM")
                .wardCode("26734")
                .wardName("Ben Nghe")
                .addressLine("1 Le Loi")
                .subtotalMinor(150_000L)
                .shippingFeeMinor(0L)
                .totalAmountMinor(150_000L)
                .createdAt(Instant.parse("2026-12-02T02:00:00Z"))
                .updatedAt(Instant.parse("2026-12-02T02:00:00Z"))
                .build();
        deliveredOrder.addItem(com.ecommerce.order.persistence.OrderItemEntity.builder()
                .id(UUID.randomUUID())
                .productId("p-audio")
                .skuId("airpods-pro-2")
                .productVersion(1L)
                .productName("AirPods Pro")
                .brand("Apple")
                .categoryName("Am thanh")
                .variantLabel("Trang USB-C")
                .unitPriceMinor(150_000L)
                .quantity(1)
                .lineTotalMinor(150_000L)
                .build());
        orderRepository.saveAndFlush(deliveredOrder);

        // Order 3 (CANCELLED): also has Nova X15 for userA.
        com.ecommerce.order.persistence.OrderEntity cancelledOrder = com.ecommerce.order.persistence.OrderEntity.builder()
                .id(UUID.randomUUID())
                .orderCode("ORD-20261202-CNCL03")
                .userId(userA)
                .idempotencyKey("idem-cncl-3")
                .status(OrderStatus.CANCELLED)
                .paymentMethod(PaymentMethod.MOMO)
                .paymentStatus(PaymentStatus.REFUNDED)
                .recipientName("Customer A")
                .recipientPhone("0901111111")
                .provinceCode("79")
                .provinceName("HCM")
                .wardCode("26734")
                .wardName("Ben Nghe")
                .addressLine("1 Le Loi")
                .subtotalMinor(100_000L)
                .shippingFeeMinor(0L)
                .totalAmountMinor(100_000L)
                .createdAt(Instant.parse("2026-12-02T01:00:00Z"))
                .updatedAt(Instant.parse("2026-12-02T01:00:00Z"))
                .build();
        cancelledOrder.addItem(com.ecommerce.order.persistence.OrderItemEntity.builder()
                .id(UUID.randomUUID())
                .productId("p-nova")
                .skuId("nova-blue-128")
                .productVersion(2L)
                .productName("Nova X15")
                .brand("Nova")
                .categoryName("Dien thoai")
                .variantLabel("Xanh 128GB")
                .unitPriceMinor(100_000L)
                .quantity(1)
                .lineTotalMinor(100_000L)
                .build());
        orderRepository.saveAndFlush(cancelledOrder);

        // Order 4 (CONFIRMED): belongs to userB, must never leak into userA results or counts.
        OrderFixtures.seedOrder(orderRepository, userB, "ORD-20261202-OTHERB", OrderStatus.CONFIRMED, PaymentMethod.COD, PaymentStatus.UNPAID);

        OrderServiceGrpc.OrderServiceBlockingStub stub = OrderServiceGrpc.newBlockingStub(channel);

        ListOrdersResponse novaConfirmed = stub.listOrders(ListOrdersRequest.newBuilder()
                .setUserId(userA.toString())
                .setStatus("CONFIRMED")
                .setQuery("nova x15")
                .setPage(1)
                .setPageSize(10)
                .build());
        assertThat(novaConfirmed.getItemsCount()).isEqualTo(1);
        assertThat(novaConfirmed.getTotalItems()).isEqualTo(1L);
        assertThat(novaConfirmed.getItems(0).getOrderCode()).isEqualTo("ORD-20261202-MULTI1");
        assertThat(novaConfirmed.getItems(0).getItems(0).getItemId()).isNotBlank();
        assertThat(novaConfirmed.getItems(0).getItems(0).hasProductSnapshot()).isFalse();
        assertThat(novaConfirmed.getStatusCountsMap())
                .containsEntry("CONFIRMED", 1L)
                .containsEntry("CANCELLED", 1L)
                .containsEntry("DELIVERED", 0L);

        // Search by order code substring and variant label.
        ListOrdersResponse byCode = stub.listOrders(ListOrdersRequest.newBuilder()
                .setUserId(userA.toString())
                .setQuery("dlvr02")
                .setPage(1)
                .setPageSize(10)
                .build());
        assertThat(byCode.getTotalItems()).isEqualTo(1L);
        assertThat(byCode.getItems(0).getOrderCode()).isEqualTo("ORD-20261202-DLVR02");

        ListOrdersResponse byVariant = stub.listOrders(ListOrdersRequest.newBuilder()
                .setUserId(userA.toString())
                .setQuery("usb-c")
                .setPage(1)
                .setPageSize(10)
                .build());
        assertThat(byVariant.getTotalItems()).isEqualTo(1L);
        assertThat(byVariant.getItems(0).getOrderCode()).isEqualTo("ORD-20261202-DLVR02");

        // Wildcard characters must be escaped and matched literally.
        ListOrdersResponse wildcard = stub.listOrders(ListOrdersRequest.newBuilder()
                .setUserId(userA.toString())
                .setQuery("%")
                .setPage(1)
                .setPageSize(10)
                .build());
        assertThat(wildcard.getTotalItems()).isZero();
        assertThat(wildcard.getStatusCountsMap().values()).allMatch(count -> count == 0L);

        // Single-order GetOrder includes rich productSnapshot while legacy item without snapshot returns cleanly.
        var single = stub.getOrder(GetOrderRequest.newBuilder()
                .setUserId(userA.toString())
                .setOrderId(multiItemOrder.getId().toString())
                .build());
        assertThat(single.getOrder().getItemsList())
                .anySatisfy(item -> {
                    assertThat(item.getSkuId()).isEqualTo("nova-black-256");
                    assertThat(item.hasProductSnapshot()).isTrue();
                    assertThat(item.getProductSnapshot().getShortDescription()).isEqualTo("Flagship");
                })
                .anySatisfy(item -> {
                    assertThat(item.getSkuId()).isEqualTo("nova-case-clear");
                    assertThat(item.hasProductSnapshot()).isFalse();
                });
    }
}
