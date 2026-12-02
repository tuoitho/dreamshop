import type { OrderItemSnapshot } from "./types"

export function buildOrderItemSnapshotPath(
  orderId: string,
  item: Pick<OrderItemSnapshot, "itemId" | "skuId">
): string {
  const key = item.itemId?.trim() || item.skuId
  return `/don-hang/${encodeURIComponent(orderId)}/san-pham/${encodeURIComponent(key)}`
}

export function findOrderItemByKey(
  items: OrderItemSnapshot[],
  itemKey: string
): OrderItemSnapshot | undefined {
  const normalized = itemKey.trim()
  if (!normalized) {
    return undefined
  }
  return items.find((item) => item.itemId === normalized || item.skuId === normalized)
}

export function formatOrderDateTime(iso?: string): string {
  if (!iso) {
    return ""
  }
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) {
    return ""
  }
  return new Intl.DateTimeFormat("vi-VN", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(date)
}
