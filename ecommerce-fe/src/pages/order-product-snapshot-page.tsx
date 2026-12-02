import { useCallback, useEffect, useMemo, useState } from "react"
import { Link, useParams } from "react-router-dom"
import {
  ArrowLeft,
  ArrowUpRight,
  CheckCircle2,
  ChevronRight,
  Clock,
  FileText,
  History,
  Info,
  Loader2,
  Package,
  PlayCircle,
  ShieldCheck,
  Tag,
} from "lucide-react"
import { ProductImage } from "@/components/product-image"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Separator } from "@/components/ui/separator"
import { getOrder } from "@/lib/api"
import { resolveErrorMessage } from "@/lib/error-messages"
import { findOrderItemByKey, formatOrderDateTime } from "@/lib/order-snapshot"
import { getOrderStatusMeta } from "@/lib/order-status"
import type { OrderDetail } from "@/lib/types"
import { cn, formatVND } from "@/lib/utils"

export default function OrderProductSnapshotPage() {
  const { orderId = "", itemId = "" } = useParams<{ orderId: string; itemId: string }>()

  const [order, setOrder] = useState<OrderDetail | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [activeImageIndex, setActiveImageIndex] = useState(0)
  const [failedImages, setFailedImages] = useState<Record<number, boolean>>({})
  const [failedVideos, setFailedVideos] = useState<Record<number, boolean>>({})

  const loadOrder = useCallback(
    async (signal?: AbortSignal) => {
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
        setError(resolveErrorMessage(err, { fallback: "Không thể tải bản chụp sản phẩm." }))
      } finally {
        if (!signal?.aborted) {
          setLoading(false)
        }
      }
    },
    [orderId]
  )

  useEffect(() => {
    setActiveImageIndex(0)
    setFailedImages({})
    setFailedVideos({})
    const controller = new AbortController()
    void loadOrder(controller.signal)
    return () => controller.abort()
  }, [loadOrder, itemId])

  const item = useMemo(() => {
    if (!order) return undefined
    return findOrderItemByKey(order.items, itemId)
  }, [order, itemId])

  const galleryImages = useMemo(() => {
    if (!item) return []
    const raw = item.productSnapshot?.images?.filter((url) => url && url.trim()) ?? []
    if (raw.length > 0) {
      return Array.from(new Set(raw))
    }
    return item.imageUrl?.trim() ? [item.imageUrl.trim()] : []
  }, [item])

  if (loading) {
    return (
      <main className="mx-auto max-w-6xl px-4 py-12">
        <div className="flex items-center justify-center rounded-2xl border bg-card py-20">
          <Loader2 className="mr-2 size-5 animate-spin text-primary" />
          <span className="text-sm text-muted-foreground">Đang tải bản chụp sản phẩm...</span>
        </div>
      </main>
    )
  }

  if (error || !order) {
    return (
      <main className="mx-auto max-w-4xl px-4 py-12">
        <div className="rounded-2xl border bg-card p-10 text-center">
          <p className="text-sm text-destructive">{error ?? "Không tìm thấy đơn hàng."}</p>
          <Button variant="outline" className="mt-4" asChild>
            <Link to="/don-hang">Quay lại đơn mua</Link>
          </Button>
        </div>
      </main>
    )
  }

  if (!item) {
    return (
      <main className="mx-auto max-w-4xl px-4 py-12">
        <div className="flex flex-col items-center rounded-2xl border bg-card p-10 text-center">
          <div className="mb-3 grid size-14 place-items-center rounded-2xl bg-muted text-muted-foreground">
            <Package className="size-7" />
          </div>
          <h1 className="font-serif text-lg font-bold">Không tìm thấy sản phẩm trong đơn hàng này</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Liên kết bản chụp không khớp với sản phẩm nào trong đơn{" "}
            <span className="font-mono font-semibold text-foreground">{order.orderCode}</span>.
          </p>
          <Button variant="outline" className="mt-5" asChild>
            <Link to={`/don-hang/${encodeURIComponent(order.orderId)}`}>
              <ArrowLeft className="mr-1.5 size-4" />
              Quay lại đơn hàng
            </Link>
          </Button>
        </div>
      </main>
    )
  }

  const snapshot = item.productSnapshot
  const hasRichSnapshot = Boolean(
    snapshot &&
      (snapshot.shortDescription?.trim() ||
        snapshot.description?.trim() ||
        (snapshot.details && snapshot.details.length > 0) ||
        (snapshot.images && snapshot.images.length > 0) ||
        (snapshot.videos && snapshot.videos.length > 0))
  )
  const originalPrice = snapshot?.originalPrice ?? 0
  const hasDiscount = originalPrice > item.unitPrice && item.unitPrice > 0
  const discountPercent = hasDiscount
    ? Math.round(((originalPrice - item.unitPrice) / originalPrice) * 100)
    : 0
  const statusMeta = getOrderStatusMeta(order.status, order.paymentStatus)
  const formattedDate = formatOrderDateTime(order.createdAt)
  const liveProductUrl = `/san-pham/${encodeURIComponent(item.productId)}`
  const orderDetailUrl = `/don-hang/${encodeURIComponent(order.orderId)}`
  const activeImageUrl = galleryImages[activeImageIndex]
  const showActiveImage = Boolean(activeImageUrl && !failedImages[activeImageIndex])
  const videos = snapshot?.videos?.filter((url) => url && url.trim()) ?? []

  return (
    <main className="mx-auto max-w-6xl px-4 py-6 sm:py-8">
      <nav aria-label="Điều hướng" className="mb-4 flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
        <Link to="/don-hang" className="transition-colors hover:text-foreground">
          Đơn mua của tôi
        </Link>
        <ChevronRight className="size-3.5" />
        <Link to={orderDetailUrl} className="font-mono transition-colors hover:text-foreground">
          {order.orderCode}
        </Link>
        <ChevronRight className="size-3.5" />
        <span className="font-medium text-foreground">Bản chụp sản phẩm</span>
      </nav>

      <section
        data-testid="snapshot-banner"
        className="mb-6 flex flex-col gap-4 rounded-2xl border border-primary/25 bg-surface-warm p-4 sm:flex-row sm:items-center sm:justify-between sm:p-5"
      >
        <div className="flex items-start gap-3">
          <div className="grid size-10 shrink-0 place-items-center rounded-xl bg-primary/15 text-primary">
            <History className="size-5" />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <p className="text-sm font-bold text-foreground">
                Bản chụp sản phẩm tại thời điểm đặt hàng
              </p>
              {item.expectedProductVersion > 0 && (
                <Badge variant="outline" className="border-primary/30 bg-background/80 font-mono text-[11px]">
                  Phiên bản v{item.expectedProductVersion}
                </Badge>
              )}
            </div>
            <p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
              <span>
                Đơn hàng{" "}
                <Link to={orderDetailUrl} className="font-mono font-semibold text-foreground underline-offset-2 hover:underline">
                  {order.orderCode}
                </Link>
              </span>
              {formattedDate && (
                <>
                  <span>•</span>
                  <span className="inline-flex items-center gap-1">
                    <Clock className="size-3.5" />
                    Đặt lúc {formattedDate}
                  </span>
                </>
              )}
            </p>
          </div>
        </div>

        <Button asChild size="sm" className="shrink-0" data-testid="snapshot-live-link">
          <Link to={liveProductUrl}>
            Xem trực tiếp
            <ArrowUpRight className="ml-1 size-4" />
          </Link>
        </Button>
      </section>

      <div className="grid gap-8 rounded-2xl border bg-card p-5 sm:p-7 lg:grid-cols-12">
        <div className="space-y-4 lg:col-span-5">
          <div className="relative aspect-square overflow-hidden rounded-2xl border bg-muted">
            {showActiveImage ? (
              <img
                data-testid="snapshot-gallery-main"
                src={activeImageUrl}
                alt={item.expectedName}
                className="size-full object-cover"
                onError={() =>
                  setFailedImages((prev) => ({
                    ...prev,
                    [activeImageIndex]: true,
                  }))
                }
              />
            ) : (
              <ProductImage label={item.expectedName} />
            )}
            <div className="pointer-events-none absolute left-3 top-3">
              <Badge variant="secondary" className="bg-background/90 text-xs shadow-xs backdrop-blur-xs">
                Ảnh bản chụp
              </Badge>
            </div>
          </div>

          {galleryImages.length > 1 && (
            <div className="flex gap-2.5 overflow-x-auto pb-1">
              {galleryImages.map((imgUrl, idx) => {
                const selected = idx === activeImageIndex
                return (
                  <button
                    key={`${imgUrl}-${idx}`}
                    type="button"
                    aria-label={`Xem ảnh ${idx + 1}`}
                    onClick={() => setActiveImageIndex(idx)}
                    className={cn(
                      "size-16 shrink-0 overflow-hidden rounded-xl border-2 bg-muted transition-all",
                      selected
                        ? "border-primary ring-2 ring-primary/20"
                        : "border-border opacity-80 hover:opacity-100"
                    )}
                  >
                    {!failedImages[idx] ? (
                      <img
                        src={imgUrl}
                        alt={`${item.expectedName} - ảnh ${idx + 1}`}
                        className="size-full object-cover"
                        onError={() =>
                          setFailedImages((prev) => ({
                            ...prev,
                            [idx]: true,
                          }))
                        }
                      />
                    ) : (
                      <ProductImage label={item.expectedName} />
                    )}
                  </button>
                )
              })}
            </div>
          )}

          {videos.length > 0 && (
            <div className="space-y-2.5 pt-2">
              <p className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                <PlayCircle className="size-4 text-primary" />
                Video bản chụp
              </p>
              <div className="space-y-2">
                {videos.map((videoUrl, idx) =>
                  failedVideos[idx] ? (
                    <div
                      key={`${videoUrl}-${idx}`}
                      className="rounded-xl border border-dashed bg-muted/40 p-3 text-xs text-muted-foreground"
                    >
                      Video bản chụp không còn khả dụng.
                    </div>
                  ) : (
                    <video
                      key={`${videoUrl}-${idx}`}
                      data-testid={`snapshot-video-${idx}`}
                      src={videoUrl}
                      controls
                      preload="metadata"
                      className="w-full rounded-xl border bg-black/90"
                      onError={() =>
                        setFailedVideos((prev) => ({
                          ...prev,
                          [idx]: true,
                        }))
                      }
                    />
                  )
                )}
              </div>
            </div>
          )}
        </div>

        <div className="flex flex-col lg:col-span-7">
          <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
            {item.brand && (
              <span className="font-semibold uppercase tracking-wider text-primary">{item.brand}</span>
            )}
            {item.brand && item.categoryName && <span>•</span>}
            {item.categoryName && <span>{item.categoryName}</span>}
          </div>

          <h1 className="mt-2 font-serif text-2xl font-bold tracking-tight text-foreground sm:text-3xl">
            {item.expectedName}
          </h1>

          {snapshot?.shortDescription && (
            <p className="mt-2.5 text-sm leading-relaxed text-muted-foreground">
              {snapshot.shortDescription}
            </p>
          )}

          <div className="mt-5 rounded-2xl border border-border/80 bg-surface-warm/70 p-4">
            <p className="text-xs font-medium text-muted-foreground">Giá tại thời điểm đặt hàng</p>
            <div className="mt-1 flex flex-wrap items-baseline gap-2.5">
              <span className="text-2xl font-extrabold text-commerce tabular-nums sm:text-3xl">
                {formatVND(item.unitPrice)}
              </span>
              {hasDiscount && (
                <>
                  <span className="text-sm text-muted-foreground line-through tabular-nums">
                    {formatVND(originalPrice)}
                  </span>
                  <Badge className="bg-commerce text-commerce-foreground hover:bg-commerce">
                    -{discountPercent}%
                  </Badge>
                </>
              )}
            </div>
            <p className="mt-2 text-xs text-muted-foreground tabular-nums">
              Thành tiền dòng hàng: {formatVND(item.unitPrice)} × {item.quantity} ={" "}
              <span className="font-bold text-foreground">
                {formatVND(item.lineTotal || item.unitPrice * item.quantity)}
              </span>
            </p>
          </div>

          <div className="mt-5 grid gap-3 rounded-2xl border bg-background/60 p-4 sm:grid-cols-2">
            <div className="flex items-start gap-2.5">
              <Tag className="mt-0.5 size-4 shrink-0 text-primary" />
              <div>
                <p className="text-xs text-muted-foreground">Phân loại đã chọn</p>
                <p className="text-sm font-semibold text-foreground">
                  {item.variantLabel || "Mặc định"}
                </p>
              </div>
            </div>
            <div className="flex items-start gap-2.5">
              <Package className="mt-0.5 size-4 shrink-0 text-primary" />
              <div>
                <p className="text-xs text-muted-foreground">Số lượng & mã SKU</p>
                <p className="text-sm font-semibold text-foreground">
                  {item.quantity} sản phẩm • <span className="font-mono text-xs">{item.skuId}</span>
                </p>
              </div>
            </div>
            <div className="flex items-start gap-2.5 sm:col-span-2">
              <ShieldCheck className="mt-0.5 size-4 shrink-0 text-primary" />
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs text-muted-foreground">Trạng thái đơn hàng:</span>
                <Badge variant="outline" className={statusMeta.className}>
                  {statusMeta.label}
                </Badge>
              </div>
            </div>
          </div>

          <div className="mt-6 flex flex-wrap items-center gap-3">
            <Button asChild>
              <Link to={liveProductUrl}>
                Xem trực tiếp
                <ArrowUpRight className="ml-1.5 size-4" />
              </Link>
            </Button>
            <Button variant="outline" asChild>
              <Link to={orderDetailUrl}>
                <ArrowLeft className="mr-1.5 size-4" />
                Quay lại đơn hàng
              </Link>
            </Button>
            {order.status === "DELIVERED" && (
              <Button variant="secondary" asChild>
                <Link
                  to={`/san-pham/${encodeURIComponent(item.productId)}?reviewOrder=${encodeURIComponent(order.orderId)}#reviews`}
                >
                  Đánh giá sản phẩm
                </Link>
              </Button>
            )}
          </div>
        </div>
      </div>

      {hasRichSnapshot ? (
        ((snapshot?.details && snapshot.details.length > 0) || Boolean(snapshot?.description?.trim())) && (
          <div className="mt-6 grid gap-6 lg:grid-cols-12">
            {snapshot?.details && snapshot.details.length > 0 && (
              <section className="rounded-2xl border bg-card p-6 lg:col-span-5">
                <h2 className="flex items-center gap-2 font-serif text-lg font-bold">
                  <CheckCircle2 className="size-5 text-primary" />
                  Thông số & điểm nổi bật lúc đặt
                </h2>
                <Separator className="my-4" />
                <ul className="space-y-2.5 text-sm text-foreground">
                  {snapshot.details.map((detail, idx) => (
                    <li key={idx} className="flex items-start gap-2.5">
                      <span className="mt-1.5 size-1.5 shrink-0 rounded-full bg-primary" />
                      <span>{detail}</span>
                    </li>
                  ))}
                </ul>
              </section>
            )}

            {snapshot?.description?.trim() && (
              <section
                className={cn(
                  "rounded-2xl border bg-card p-6",
                  snapshot.details && snapshot.details.length > 0 ? "lg:col-span-7" : "lg:col-span-12"
                )}
              >
                <h2 className="flex items-center gap-2 font-serif text-lg font-bold">
                  <FileText className="size-5 text-primary" />
                  Mô tả sản phẩm lúc đặt hàng
                </h2>
                <Separator className="my-4" />
                <div className="whitespace-pre-line text-sm leading-relaxed text-foreground/90">
                  {snapshot.description}
                </div>
              </section>
            )}
          </div>
        )
      ) : (
        <section
          data-testid="snapshot-legacy-notice"
          className="mt-6 flex flex-col gap-3 rounded-2xl border border-dashed bg-muted/30 p-5 sm:flex-row sm:items-center sm:justify-between"
        >
          <div className="flex items-start gap-3">
            <Info className="mt-0.5 size-5 shrink-0 text-muted-foreground" />
            <div className="text-sm">
              <p className="font-semibold text-foreground">Bản chụp cơ bản từ đơn hàng cũ</p>
              <p className="mt-0.5 text-muted-foreground">
                Đơn hàng này được đặt trước khi hệ thống lưu mô tả chi tiết và bộ ảnh mở rộng. Bạn có thể bấm{" "}
                <span className="font-medium text-foreground">Xem trực tiếp</span> để xem thông tin sản phẩm hiện hành.
              </p>
            </div>
          </div>
          <Button variant="outline" size="sm" asChild className="shrink-0">
            <Link to={liveProductUrl}>
              Xem trực tiếp
              <ArrowUpRight className="ml-1 size-4" />
            </Link>
          </Button>
        </section>
      )}
    </main>
  )
}
