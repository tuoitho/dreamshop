import { useCallback, useEffect, useState } from "react"
import { Link, useParams, useSearchParams } from "react-router-dom"
import { AlertTriangle, ArrowLeft, ArrowUpRight, CheckCircle2, Clock, ExternalLink, History, Loader2, MapPin, RefreshCw, Truck } from "lucide-react"
import { OrderTimeline } from "@/components/order/order-timeline"
import { ProductImage } from "@/components/product-image"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Separator } from "@/components/ui/separator"
import { cancelOrder, getOrder } from "@/lib/api"
import { resolveErrorMessage } from "@/lib/error-messages"
import { buildOrderItemSnapshotPath } from "@/lib/order-snapshot"
import { isCustomerCancellable, orderStatusLabel } from "@/lib/order-status"
import type { OrderDetail, OrderItemSnapshot } from "@/lib/types"
import { formatVND } from "@/lib/utils"

function DetailItemThumb({ item }: { item: OrderItemSnapshot }) {
  const [imgError, setImgError] = useState(false)

  if (item.imageUrl && !imgError) {
    return (
      <img
        src={item.imageUrl}
        alt={item.expectedName}
        className="size-full object-cover"
        onError={() => setImgError(true)}
      />
    )
  }

  return <ProductImage label={item.expectedName} />
}

function formatPaymentStatus(paymentStatus: string): string {
  switch (paymentStatus) {
    case "PAID":
      return "Đã thanh toán"
    case "PENDING":
      return "Đang chờ thanh toán"
    case "UNPAID":
      return "Thanh toán khi nhận hàng"
    case "FAILED":
      return "Thanh toán thất bại"
    case "REFUND_REQUIRED":
    case "REFUND_FAILED":
      return "Đang xử lý hoàn tiền"
    case "REFUNDED":
      return "Đã hoàn tiền"
    default:
      return paymentStatus
  }
}

export default function OrderDetailPage() {
  const { orderId = "" } = useParams()
  const [searchParams] = useSearchParams()
  const justPlaced = searchParams.get("placed") === "1"

  const [order, setOrder] = useState<OrderDetail | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [cancelling, setCancelling] = useState(false)

  const loadDetail = useCallback(async (signal?: AbortSignal) => {
    if (!orderId) {
      setLoading(false)
      setError("Không tìm thấy mã đơn hàng.")
      return
    }
    setLoading(true)
    setError(null)
    try {
      const data = await getOrder(orderId, signal)
      setOrder(data)
    } catch (err) {
      if (signal?.aborted) {
        return
      }
      setError(resolveErrorMessage(err, { fallback: "Không thể tải chi tiết đơn hàng." }))
    } finally {
      if (!signal?.aborted) {
        setLoading(false)
      }
    }
  }, [orderId])

  useEffect(() => {
    const controller = new AbortController()
    void loadDetail(controller.signal)
    return () => controller.abort()
  }, [loadDetail])

  async function handleCancel() {
    if (!order) {
      return
    }
    setCancelling(true)
    try {
      const updated = await cancelOrder(order.orderId)
      setOrder(updated)
    } catch {
      // Mutation error toast is handled centrally by api.ts.
    } finally {
      setCancelling(false)
    }
  }

  if (loading) {
    return (
      <main className="mx-auto max-w-4xl px-4 py-12">
        <div className="flex items-center justify-center rounded-2xl border bg-card py-16">
          <Loader2 className="mr-2 size-5 animate-spin text-primary" />
          <span className="text-sm text-muted-foreground">Đang tải chi tiết đơn hàng...</span>
        </div>
      </main>
    )
  }

  if (error || !order) {
    return (
      <main className="mx-auto max-w-4xl px-4 py-12">
        <div className="rounded-2xl border bg-card p-8 text-center">
          <p className="text-sm text-destructive">{error ?? "Không tìm thấy đơn hàng."}</p>
          <Button variant="outline" className="mt-4" asChild>
            <Link to="/don-hang">Quay lại đơn mua</Link>
          </Button>
        </div>
      </main>
    )
  }

  return (
    <main className="mx-auto max-w-4xl px-4 py-8">
      <div className="mb-4">
        <Button variant="ghost" size="sm" asChild>
          <Link to="/don-hang">
            <ArrowLeft className="mr-1 size-4" />
            Đơn mua của tôi
          </Link>
        </Button>
      </div>

      {justPlaced && order.status === "CONFIRMED" && (
        <div className="mb-6 flex items-start gap-3 rounded-2xl border border-emerald-500/30 bg-emerald-500/10 p-4 text-sm text-emerald-900 dark:text-emerald-200">
          <CheckCircle2 className="mt-0.5 size-5 shrink-0 text-emerald-600" />
          <div>
            <p className="font-bold">Đặt hàng thành công!</p>
            <p className="mt-0.5">
              Đơn hàng <span className="font-mono font-semibold">{order.orderCode}</span> đã được ghi nhận và giữ hàng trong kho.
            </p>
          </div>
        </div>
      )}

      {order.status === "PENDING_CONFIRMATION" && (
        <div className="mb-6 flex flex-wrap items-start justify-between gap-3 rounded-2xl border border-amber-500/30 bg-amber-500/10 p-4 text-sm text-amber-900 dark:text-amber-200">
          <div className="flex items-start gap-3">
            <Clock className="mt-0.5 size-5 shrink-0 text-amber-600" />
            <div>
              <p className="font-bold">{justPlaced ? "Đặt hàng thành công!" : "Đơn hàng đang chờ xác nhận"}</p>
              <p className="mt-0.5">
                Đơn hàng <span className="font-mono font-semibold">{order.orderCode}</span> đang chờ xác nhận, hệ thống
                sẽ tự xác nhận trong khoảng 1 phút.
              </p>
            </div>
          </div>
          <Button type="button" size="sm" variant="outline" onClick={() => void loadDetail()}>
            <RefreshCw className="mr-1 size-4" />
            Làm mới
          </Button>
        </div>
      )}

      {order.status === "CANCELLED" && order.paymentStatus === "REFUNDED" && (
        <div className="mb-6 flex items-start gap-3 rounded-2xl border border-emerald-500/30 bg-emerald-500/10 p-4 text-sm text-emerald-900 dark:text-emerald-200">
          <CheckCircle2 className="mt-0.5 size-5 shrink-0 text-emerald-600" />
          <div>
            <p className="font-bold">Đơn hàng đã được hoàn tiền</p>
            <p className="mt-0.5">
              Khoản thanh toán MoMo cho đơn hàng này đã được hoàn lại thành công.
              {order.refundTransId && (
                <>
                  {" "}
                  Mã giao dịch hoàn tiền: <span className="font-mono font-semibold">{order.refundTransId}</span>.
                </>
              )}
            </p>
          </div>
        </div>
      )}

      {order.status === "CANCELLED" &&
        (order.paymentStatus === "REFUND_REQUIRED" || order.paymentStatus === "REFUND_FAILED") && (
          <div className="mb-6 flex items-start gap-3 rounded-2xl border border-amber-500/40 bg-amber-500/10 p-4 text-sm text-amber-900 dark:text-amber-200">
            <AlertTriangle className="mt-0.5 size-5 shrink-0 text-amber-600" />
            <div>
              <p className="font-bold">Đơn hàng đang xử lý hoàn tiền</p>
              <p className="mt-0.5">
                Hệ thống đã ghi nhận yêu cầu hoàn tiền MoMo cho đơn hàng này và đang tiến hành xử lý.
              </p>
            </div>
          </div>
        )}

      <div className="rounded-2xl border bg-card p-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <p className="text-xs text-muted-foreground">Mã đơn hàng</p>
            <h1 className="font-mono text-xl font-extrabold">{order.orderCode}</h1>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant="outline">{orderStatusLabel(order.status)}</Badge>
            <Badge variant="secondary">{formatPaymentStatus(order.paymentStatus)}</Badge>
          </div>
        </div>

        <Separator className="my-5" />

        <div className="grid gap-6 md:grid-cols-2">
          <div>
            <h2 className="mb-2 flex items-center gap-1.5 text-sm font-bold">
              <MapPin className="size-4 text-primary" />
              Địa chỉ nhận hàng
            </h2>
            <p className="text-sm font-semibold">
              {order.shippingAddress.recipientName} • {order.shippingAddress.phone}
            </p>
            <p className="mt-1 text-sm text-muted-foreground">
              {order.shippingAddress.addressLine}, {order.shippingAddress.wardName},{" "}
              {order.shippingAddress.provinceName}
            </p>
            {order.note && (
              <p className="mt-2 text-xs text-muted-foreground">Ghi chú: {order.note}</p>
            )}
            {(order.shippingCarrier || order.trackingNumber) && (
              <p className="mt-2 flex flex-wrap items-center gap-1.5 text-sm">
                <Truck className="size-4 text-primary" />
                <span>Vận chuyển:</span>
                <span className="font-semibold">{order.shippingCarrier || "—"}</span>
                <span className="text-muted-foreground">• Mã vận đơn:</span>
                <span className="font-mono font-semibold">{order.trackingNumber || "—"}</span>
              </p>
            )}
          </div>

          <div>
            <h2 className="mb-2 text-sm font-bold">Thông tin thanh toán</h2>
            <p className="text-sm">
              Phương thức:{" "}
              <span className="font-semibold">
                {order.paymentMethod === "MOMO" ? "Ví điện tử MoMo" : "Thanh toán khi nhận hàng (COD)"}
              </span>
            </p>
            <p className="mt-1 text-sm text-muted-foreground">
              Trạng thái thanh toán: {formatPaymentStatus(order.paymentStatus)}
            </p>
            {order.cancelReason && (
              <p className="mt-1 text-xs text-destructive">Lý do hủy: {order.cancelReason}</p>
            )}
          </div>
        </div>

        <Separator className="my-5" />

        <h2 className="mb-3 text-sm font-bold">Sản phẩm đã đặt</h2>
        <div className="divide-y">
          {order.items.map((item, idx) => {
            const snapshotPath = buildOrderItemSnapshotPath(order.orderId, item)
            return (
              <div key={item.itemId || item.cartItemId || `${item.skuId}-${idx}`} className="flex items-center gap-3 py-3">
                <Link
                  to={snapshotPath}
                  aria-label={`Xem bản chụp ${item.expectedName}`}
                  className="size-16 shrink-0 overflow-hidden rounded-lg border bg-muted transition-opacity hover:opacity-90"
                >
                  <DetailItemThumb item={item} />
                </Link>
                <div className="min-w-0 flex-1">
                  <Link
                    to={snapshotPath}
                    className="block truncate text-sm font-semibold hover:text-primary"
                  >
                    {item.expectedName}
                  </Link>
                  <p className="text-xs text-muted-foreground">
                    {item.variantLabel ? `${item.variantLabel} • ` : ""}Đơn giá {formatVND(item.unitPrice)} × {item.quantity}
                  </p>
                  <div className="mt-1 flex flex-wrap items-center gap-3 text-xs">
                    <Link
                      to={snapshotPath}
                      className="inline-flex items-center gap-1 font-medium text-primary hover:underline"
                    >
                      <History className="size-3" />
                      Xem bản chụp
                    </Link>
                    <Link
                      to={`/san-pham/${encodeURIComponent(item.productId)}`}
                      className="inline-flex items-center gap-0.5 text-muted-foreground hover:text-foreground hover:underline"
                    >
                      Xem trực tiếp
                      <ArrowUpRight className="size-3" />
                    </Link>
                  </div>
                </div>
                <div className="flex shrink-0 flex-col items-end gap-1.5 text-right">
                  <div className="text-sm font-bold tabular-nums">
                    {formatVND(item.lineTotal || item.unitPrice * item.quantity)}
                  </div>
                  {order.status === "DELIVERED" && (
                    <Link
                      to={`/san-pham/${item.productId}?reviewOrder=${encodeURIComponent(order.orderId)}#reviews`}
                      className="text-xs font-semibold text-primary hover:underline"
                    >
                      Đánh giá sản phẩm
                    </Link>
                  )}
                </div>
              </div>
            )
          })}
        </div>

        <Separator className="my-5" />

        <div className="ml-auto max-w-xs space-y-2 text-sm">
          <div className="flex justify-between">
            <span className="text-muted-foreground">Tạm tính</span>
            <span>{formatVND(order.subtotal)}</span>
          </div>
          <div className="flex justify-between">
            <span className="text-muted-foreground">Phí vận chuyển</span>
            <span>{order.shippingFee === 0 ? "Miễn phí" : formatVND(order.shippingFee)}</span>
          </div>
          <Separator />
          <div className="flex justify-between text-base font-extrabold">
            <span>Tổng cộng</span>
            <span className="text-commerce tabular-nums">{formatVND(order.totalAmount)}</span>
          </div>
        </div>

        {order.statusHistory && order.statusHistory.length > 0 && (
          <>
            <Separator className="my-5" />
            <OrderTimeline history={order.statusHistory} />
          </>
        )}

        {isCustomerCancellable(order.status) && (
          <div className="mt-6 flex flex-wrap justify-end gap-3 border-t pt-4">
            {order.status === "PENDING_PAYMENT" && order.payUrl && (
              <Button asChild>
                <a href={order.payUrl}>
                  Thanh toán qua MoMo
                  <ExternalLink className="ml-1 size-4" />
                </a>
              </Button>
            )}
            <Button
              type="button"
              variant="outline"
              disabled={cancelling}
              onClick={() => void handleCancel()}
            >
              {cancelling ? "Đang hủy..." : "Hủy đơn hàng"}
            </Button>
          </div>
        )}
      </div>
    </main>
  )
}
