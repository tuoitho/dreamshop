package com.ecommerce.order.application;

import com.ecommerce.contracts.common.v1.Money;
import com.ecommerce.contracts.order.v1.CreateOrderResponse;
import com.ecommerce.contracts.order.v1.OrderDetail;
import com.ecommerce.contracts.order.v1.OrderItem;
import com.ecommerce.contracts.order.v1.OrderItemProductSnapshot;
import com.ecommerce.contracts.order.v1.OrderStatusChange;
import com.ecommerce.contracts.order.v1.ShippingAddressSnapshot;
import com.ecommerce.order.persistence.OrderEntity;
import com.ecommerce.order.persistence.OrderItemEntity;
import com.ecommerce.order.persistence.OrderStatusHistoryEntity;
import com.google.protobuf.InvalidProtocolBufferException;
import com.google.protobuf.util.JsonFormat;
import java.util.List;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

public final class OrderProtoMapper {
    private static final Logger log = LoggerFactory.getLogger(OrderProtoMapper.class);

    private OrderProtoMapper() {
    }

    public static OrderDetail toOrderDetail(OrderEntity order) {
        return toOrderDetail(order, false);
    }

    private static OrderDetail toOrderDetail(OrderEntity order, boolean includeProductSnapshot) {
        String currency = order.getCurrency() == null || order.getCurrency().isBlank() ? "VND" : order.getCurrency();
        OrderDetail.Builder builder = OrderDetail.newBuilder()
                .setOrderId(order.getId().toString())
                .setOrderCode(nullToEmpty(order.getOrderCode()))
                .setUserId(order.getUserId().toString())
                .setStatus(order.getStatus().name())
                .setPaymentMethod(order.getPaymentMethod().name())
                .setPaymentStatus(order.getPaymentStatus().name())
                .setShippingAddress(ShippingAddressSnapshot.newBuilder()
                        .setRecipientName(nullToEmpty(order.getRecipientName()))
                        .setPhone(nullToEmpty(order.getRecipientPhone()))
                        .setProvinceCode(nullToEmpty(order.getProvinceCode()))
                        .setProvinceName(nullToEmpty(order.getProvinceName()))
                        .setWardCode(nullToEmpty(order.getWardCode()))
                        .setWardName(nullToEmpty(order.getWardName()))
                        .setAddressLine(nullToEmpty(order.getAddressLine()))
                        .setLabel(nullToEmpty(order.getAddressLabel()))
                        .build())
                .setSubtotal(money(currency, order.getSubtotalMinor()))
                .setShippingFee(money(currency, order.getShippingFeeMinor()))
                .setTotalAmount(money(currency, order.getTotalAmountMinor()))
                .setNote(nullToEmpty(order.getNote()))
                .setPayUrl(nullToEmpty(order.getPayUrl()))
                .setCancelReason(nullToEmpty(order.getCancelReason()))
                .setPaymentExpiresAt(order.getPaymentExpiresAt() != null ? order.getPaymentExpiresAt().toString() : "")
                .setCreatedAt(order.getCreatedAt() != null ? order.getCreatedAt().toString() : "")
                .setUpdatedAt(order.getUpdatedAt() != null ? order.getUpdatedAt().toString() : "")
                .setAutoConfirmAt(order.getAutoConfirmAt() != null ? order.getAutoConfirmAt().toString() : "")
                .setShippingCarrier(nullToEmpty(order.getShippingCarrier()))
                .setTrackingNumber(nullToEmpty(order.getTrackingNumber()))
                .setRefundTransId(nullToEmpty(order.getRefundTransId()))
                .setRefundedAt(order.getRefundedAt() != null ? order.getRefundedAt().toString() : "");

        if (order.getItems() != null) {
            for (OrderItemEntity item : order.getItems()) {
                OrderItem.Builder itemBuilder = OrderItem.newBuilder()
                        .setItemId(item.getId() != null ? item.getId().toString() : "")
                        .setCartItemId(nullToEmpty(item.getCartItemId()))
                        .setProductId(nullToEmpty(item.getProductId()))
                        .setSkuId(nullToEmpty(item.getSkuId()))
                        .setExpectedProductVersion(item.getProductVersion())
                        .setExpectedName(nullToEmpty(item.getProductName()))
                        .setBrand(nullToEmpty(item.getBrand()))
                        .setCategoryName(nullToEmpty(item.getCategoryName()))
                        .setVariantLabel(nullToEmpty(item.getVariantLabel()))
                        .setImageUrl(nullToEmpty(item.getImageUrl()))
                        .setImageEmoji(nullToEmpty(item.getImageEmoji()))
                        .setUnitPrice(money(currency, item.getUnitPriceMinor()))
                        .setQuantity(item.getQuantity())
                        .setLineTotal(money(currency, item.getLineTotalMinor()));
                if (includeProductSnapshot && item.getProductSnapshotJson() != null && !item.getProductSnapshotJson().isBlank()) {
                    OrderItemProductSnapshot snapshot = parseProductSnapshot(order.getId(), item.getId(), item.getProductSnapshotJson());
                    if (snapshot != null) {
                        itemBuilder.setProductSnapshot(snapshot);
                    }
                }
                builder.addItems(itemBuilder.build());
            }
        }
        return builder.build();
    }

    public static OrderDetail toOrderDetail(OrderEntity order, List<OrderStatusHistoryEntity> history) {
        OrderDetail.Builder builder = toOrderDetail(order, true).toBuilder();
        for (OrderStatusHistoryEntity entry : history) {
            builder.addStatusHistory(OrderStatusChange.newBuilder()
                    .setFromStatus(entry.getFromStatus() != null ? entry.getFromStatus().name() : "")
                    .setToStatus(entry.getToStatus().name())
                    .setActorType(entry.getActorType().name())
                    .setReason(nullToEmpty(entry.getReason()))
                    .setShippingCarrier(nullToEmpty(entry.getShippingCarrier()))
                    .setTrackingNumber(nullToEmpty(entry.getTrackingNumber()))
                    .setCreatedAt(entry.getCreatedAt() != null ? entry.getCreatedAt().toString() : "")
                    .build());
        }
        return builder.build();
    }

    public static OrderDetail toAdminOrderDetail(OrderEntity order) {
        return withAdminRefundFields(toOrderDetail(order), order);
    }

    public static OrderDetail toAdminOrderDetail(OrderEntity order, List<OrderStatusHistoryEntity> history) {
        return withAdminRefundFields(toOrderDetail(order, history), order);
    }

    private static OrderDetail withAdminRefundFields(OrderDetail base, OrderEntity order) {
        return base.toBuilder()
                .setRefundLastError(nullToEmpty(order.getRefundLastError()))
                .setRefundActorType(nullToEmpty(order.getRefundActorType()))
                .setRefundReason(nullToEmpty(order.getRefundReason()))
                .build();
    }

    public static CreateOrderResponse toCreateOrderResponse(OrderEntity order) {
        OrderDetail detail = toOrderDetail(order);
        return CreateOrderResponse.newBuilder()
                .setOrderId(detail.getOrderId())
                .setStatus(detail.getStatus())
                .setTotalAmount(detail.getTotalAmount())
                .setOrder(detail)
                .setPayUrl(detail.getPayUrl())
                .build();
    }

    private static OrderItemProductSnapshot parseProductSnapshot(java.util.UUID orderId, java.util.UUID itemId, String json) {
        try {
            OrderItemProductSnapshot.Builder snapshotBuilder = OrderItemProductSnapshot.newBuilder();
            JsonFormat.parser().ignoringUnknownFields().merge(json, snapshotBuilder);
            return snapshotBuilder.build();
        } catch (InvalidProtocolBufferException ex) {
            log.warn("Failed to parse product_snapshot JSON for orderId={} itemId={}", orderId, itemId, ex);
            return null;
        }
    }

    private static Money money(String currency, long amountMinor) {
        return Money.newBuilder()
                .setCurrency(currency)
                .setAmountMinor(amountMinor)
                .build();
    }

    private static String nullToEmpty(String value) {
        return value == null ? "" : value;
    }
}
