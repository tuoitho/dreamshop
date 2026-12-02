package com.ecommerce.order.application;

import static org.assertj.core.api.Assertions.assertThat;

import com.ecommerce.contracts.order.v1.OrderDetail;
import com.ecommerce.contracts.order.v1.OrderItem;
import com.ecommerce.order.domain.OrderStatus;
import com.ecommerce.order.domain.PaymentMethod;
import com.ecommerce.order.domain.PaymentStatus;
import com.ecommerce.order.persistence.OrderEntity;
import com.ecommerce.order.persistence.OrderItemEntity;
import java.time.Instant;
import java.util.List;
import java.util.UUID;
import org.junit.jupiter.api.Test;

class OrderProtoMapperTest {

    @Test
    void mapsItemIdAlwaysAndProductSnapshotOnlyOnSingleOrderRead() {
        UUID orderId = UUID.randomUUID();
        UUID itemId = UUID.randomUUID();
        OrderEntity order = sampleOrder(orderId, itemId, """
                {"shortDescription":"Flagship 5G","description":"Full description","details":["AMOLED 120Hz","Pin 5000mAh"],"images":["https://cdn.example/v1.png","https://cdn.example/p1.png"],"videos":["https://cdn.example/demo.mp4"],"originalPrice":{"currency":"VND","amountMinor":"22000000"}}
                """);

        OrderDetail listView = OrderProtoMapper.toOrderDetail(order);
        assertThat(listView.getItemsCount()).isEqualTo(1);
        OrderItem listItem = listView.getItems(0);
        assertThat(listItem.getItemId()).isEqualTo(itemId.toString());
        assertThat(listItem.hasProductSnapshot()).isFalse();

        OrderDetail singleView = OrderProtoMapper.toOrderDetail(order, List.of());
        OrderItem singleItem = singleView.getItems(0);
        assertThat(singleItem.getItemId()).isEqualTo(itemId.toString());
        assertThat(singleItem.hasProductSnapshot()).isTrue();
        assertThat(singleItem.getProductSnapshot().getShortDescription()).isEqualTo("Flagship 5G");
        assertThat(singleItem.getProductSnapshot().getDescription()).isEqualTo("Full description");
        assertThat(singleItem.getProductSnapshot().getDetailsList()).containsExactly("AMOLED 120Hz", "Pin 5000mAh");
        assertThat(singleItem.getProductSnapshot().getImagesList())
                .containsExactly("https://cdn.example/v1.png", "https://cdn.example/p1.png");
        assertThat(singleItem.getProductSnapshot().getVideosList()).containsExactly("https://cdn.example/demo.mp4");
        assertThat(singleItem.getProductSnapshot().getOriginalPrice().getAmountMinor()).isEqualTo(22_000_000L);
    }

    @Test
    void handlesNullAndMalformedProductSnapshotGracefully() {
        OrderEntity legacyOrder = sampleOrder(UUID.randomUUID(), UUID.randomUUID(), null);
        OrderDetail legacyDetail = OrderProtoMapper.toOrderDetail(legacyOrder, List.of());
        assertThat(legacyDetail.getItems(0).hasProductSnapshot()).isFalse();

        OrderEntity corruptedOrder = sampleOrder(UUID.randomUUID(), UUID.randomUUID(), "{not-valid-json");
        OrderDetail corruptedDetail = OrderProtoMapper.toOrderDetail(corruptedOrder, List.of());
        assertThat(corruptedDetail.getItems(0).hasProductSnapshot()).isFalse();
    }

    private static OrderEntity sampleOrder(UUID orderId, UUID itemId, String productSnapshotJson) {
        OrderEntity order = OrderEntity.builder()
                .id(orderId)
                .orderCode("ORD-20261202-TEST01")
                .userId(UUID.randomUUID())
                .idempotencyKey("idem-1")
                .status(OrderStatus.CONFIRMED)
                .paymentMethod(PaymentMethod.COD)
                .paymentStatus(PaymentStatus.UNPAID)
                .recipientName("Nguyen Van A")
                .recipientPhone("0901234567")
                .provinceCode("79")
                .provinceName("TP. Ho Chi Minh")
                .wardCode("26740")
                .wardName("Ben Nghe")
                .addressLine("1 Le Duan")
                .currency("VND")
                .subtotalMinor(18_990_000L)
                .shippingFeeMinor(0L)
                .totalAmountMinor(18_990_000L)
                .createdAt(Instant.parse("2026-12-02T03:00:00Z"))
                .updatedAt(Instant.parse("2026-12-02T03:00:00Z"))
                .build();

        OrderItemEntity item = OrderItemEntity.builder()
                .id(itemId)
                .productId("dt-1")
                .skuId("dt-1-v1")
                .productVersion(3L)
                .productName("Nova X15")
                .brand("Nova")
                .categoryName("Dien thoai")
                .variantLabel("Den 256GB")
                .imageUrl("https://cdn.example/v1.png")
                .imageEmoji("📱")
                .unitPriceMinor(18_990_000L)
                .quantity(1)
                .lineTotalMinor(18_990_000L)
                .productSnapshotJson(productSnapshotJson)
                .build();
        order.addItem(item);
        return order;
    }
}
