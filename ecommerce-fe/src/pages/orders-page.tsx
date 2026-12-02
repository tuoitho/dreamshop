import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react"
import { Link } from "react-router-dom"
import {
  ChevronRight,
  Clock,
  CreditCard,
  ExternalLink,
  History,
  Loader2,
  Package,
  Search,
  Truck,
  X,
} from "lucide-react"
import { ProductImage } from "@/components/product-image"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { cancelOrder, listOrders } from "@/lib/api"
import { resolveErrorMessage } from "@/lib/error-messages"
import { buildOrderItemSnapshotPath, formatOrderDateTime } from "@/lib/order-snapshot"
import {
  ORDER_STATUS_TABS,
  getOrderStatusMeta,
  isCustomerCancellable,
  orderStatusLabel,
} from "@/lib/order-status"
import type { OrderDetail, OrderItemSnapshot } from "@/lib/types"
import { cn, formatVND } from "@/lib/utils"

function OrderItemThumb({ item }: { item: OrderItemSnapshot }) {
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

export default function OrdersPage() {
  const [statusFilter, setStatusFilter] = useState("")
  const [searchInput, setSearchInput] = useState("")
  const [activeQuery, setActiveQuery] = useState("")
  const [page, setPage] = useState(1)
  const [orders, setOrders] = useState<OrderDetail[]>([])
  const [totalItems, setTotalItems] = useState(0)
  const [totalPages, setTotalPages] = useState(0)
  const [statusCounts, setStatusCounts] = useState<Record<string, number>>({})
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [cancellingId, setCancellingId] = useState<string | null>(null)

  useEffect(() => {
    const trimmed = searchInput.trim()
    if (trimmed === activeQuery) {
      return
    }
    const timer = window.setTimeout(() => {
      setActiveQuery(trimmed)
      setPage(1)
    }, 300)
    return () => window.clearTimeout(timer)
  }, [searchInput, activeQuery])

  const loadOrders = useCallback(
    async (targetPage: number, targetStatus: string, targetQuery: string, signal?: AbortSignal) => {
      setLoading(true)
      setError(null)
      try {
        const result = await listOrders(
          {
            page: targetPage,
            pageSize: 10,
            status: targetStatus || undefined,
            q: targetQuery || undefined,
          },
          signal
        )
        setOrders(result.items)
        setTotalItems(result.totalItems)
        setTotalPages(result.totalPages)
        if (result.statusCounts) {
          setStatusCounts(result.statusCounts)
        }
      } catch (err) {
        if (signal?.aborted) {
          return
        }
        setError(resolveErrorMessage(err, { fallback: "Không thể tải danh sách đơn mua." }))
      } finally {
        if (!signal?.aborted) {
          setLoading(false)
        }
      }
    },
    []
  )

  useEffect(() => {
    const controller = new AbortController()
    void loadOrders(page, statusFilter, activeQuery, controller.signal)
    return () => controller.abort()
  }, [loadOrders, page, statusFilter, activeQuery])

  const allTabCount = useMemo(() => {
    const values = Object.values(statusCounts)
    if (values.length > 0) {
      return values.reduce((sum, count) => sum + count, 0)
    }
    return statusFilter === "" ? totalItems : 0
  }, [statusCounts, statusFilter, totalItems])

  function getTabCount(statusValue: string): number {
    if (!statusValue) {
      return allTabCount
    }
    return statusCounts[statusValue] ?? 0
  }

  function handleSearchSubmit(e: FormEvent) {
    e.preventDefault()
    const trimmed = searchInput.trim()
    setActiveQuery(trimmed)
    setPage(1)
  }

  function handleClearSearch() {
    setSearchInput("")
    setActiveQuery("")
    setPage(1)
  }

  async function handleCancelOrder(orderId: string) {
    setCancellingId(orderId)
    try {
      await cancelOrder(orderId)
      await loadOrders(page, statusFilter, activeQuery)
    } catch {
      // Mutation error toast is handled centrally by api.ts.
    } finally {
      setCancellingId(null)
    }
  }

  return (
    <main className="mx-auto max-w-5xl px-4 py-6 sm:py-8">
      <header className="mb-6 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-serif text-2xl font-bold tracking-tight text-foreground sm:text-3xl">
            Đơn mua của tôi
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Theo dõi trạng thái đơn hàng, tìm kiếm theo sản phẩm và xem lại bản chụp sản phẩm lúc đặt.
          </p>
        </div>
        {!loading && !error && (
          <div className="inline-flex items-center gap-2 rounded-full border bg-surface-warm px-3.5 py-1.5 text-xs font-medium text-muted-foreground">
            <Package className="size-3.5 text-primary" />
            <span>
              {activeQuery ? "Kết quả khớp:" : "Tổng đơn hàng:"}{" "}
              <strong className="font-semibold text-foreground tabular-nums">{allTabCount}</strong>
            </span>
          </div>
        )}
      </header>

      <section
        aria-label="Tìm kiếm và lọc đơn hàng"
        className="mb-6 overflow-hidden rounded-2xl border bg-card shadow-2xs"
      >
        <form onSubmit={handleSearchSubmit} className="border-b bg-surface-warm/50 p-3.5 sm:p-4">
          <div className="relative flex items-center">
            <Search className="pointer-events-none absolute left-3.5 size-4 text-muted-foreground" />
            <Input
              type="text"
              value={searchInput}
              maxLength={120}
              data-testid="orders-search-input"
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder="Tìm theo tên sản phẩm, phân loại hoặc mã đơn hàng..."
              aria-label="Tìm kiếm đơn hàng đã mua"
              className="h-10 rounded-xl bg-background pl-10 pr-10 text-sm"
            />
            {searchInput && (
              <button
                type="button"
                data-testid="orders-search-clear"
                aria-label="Xóa từ khóa tìm kiếm"
                onClick={handleClearSearch}
                className="absolute right-2.5 grid size-6 place-items-center rounded-full text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
              >
                <X className="size-3.5" />
              </button>
            )}
          </div>
          {activeQuery && (
            <p className="mt-2 text-xs text-muted-foreground">
              Đang tìm đơn hàng chứa{" "}
              <span className="font-semibold text-foreground">&ldquo;{activeQuery}&rdquo;</span>
            </p>
          )}
        </form>

        <div
          role="tablist"
          aria-label="Lọc theo trạng thái đơn hàng"
          className="flex gap-1.5 overflow-x-auto px-3 py-2.5 sm:px-4 md:flex-wrap md:overflow-visible"
        >
          {ORDER_STATUS_TABS.map((tab) => {
            const active = statusFilter === tab.value
            const count = getTabCount(tab.value)
            const testId = `orders-tab-${tab.value || "ALL"}`
            return (
              <button
                key={tab.value || "all"}
                type="button"
                role="tab"
                aria-selected={active}
                data-testid={testId}
                onClick={() => {
                  setStatusFilter(tab.value)
                  setPage(1)
                }}
                className={cn(
                  "inline-flex shrink-0 items-center gap-1.5 rounded-full border px-3.5 py-1.5 text-sm font-medium transition-colors",
                  active
                    ? "border-primary bg-primary text-primary-foreground shadow-2xs"
                    : "border-transparent bg-transparent text-muted-foreground hover:bg-muted hover:text-foreground"
                )}
              >
                <span>{tab.label}</span>
                <span
                  className={cn(
                    "inline-flex min-w-5 items-center justify-center rounded-full px-1.5 py-0.5 text-[11px] font-semibold tabular-nums",
                    active
                      ? "bg-primary-foreground/20 text-primary-foreground"
                      : count > 0
                        ? "bg-secondary text-secondary-foreground"
                        : "bg-muted text-muted-foreground"
                  )}
                >
                  {count}
                </span>
              </button>
            )
          })}
        </div>
      </section>

      {loading ? (
        <div className="flex items-center justify-center rounded-2xl border bg-card py-16">
          <Loader2 className="mr-2 size-5 animate-spin text-primary" />
          <span className="text-sm text-muted-foreground">Đang tải đơn mua...</span>
        </div>
      ) : error ? (
        <div className="rounded-2xl border bg-card p-8 text-center">
          <p className="text-sm text-destructive">{error}</p>
          <Button
            type="button"
            variant="outline"
            className="mt-4"
            onClick={() => void loadOrders(page, statusFilter, activeQuery)}
          >
            Thử lại
          </Button>
        </div>
      ) : orders.length === 0 ? (
        <div className="flex flex-col items-center rounded-2xl border bg-card p-12 text-center">
          <div className="mb-3 grid size-16 place-items-center rounded-2xl bg-primary/10 text-primary">
            {activeQuery ? <Search className="size-7" /> : <Package className="size-8" />}
          </div>
          {activeQuery ? (
            <>
              <h2 className="font-serif text-lg font-bold">
                Không tìm thấy đơn hàng khớp với &ldquo;{activeQuery}&rdquo;
              </h2>
              <p className="mt-1 text-sm text-muted-foreground">
                Thử tìm bằng tên sản phẩm ngắn gọn hơn, mã đơn hàng hoặc xóa bộ lọc trạng thái.
              </p>
              <div className="mt-5 flex flex-wrap justify-center gap-2">
                <Button type="button" variant="outline" onClick={handleClearSearch}>
                  Xóa tìm kiếm
                </Button>
                {statusFilter && (
                  <Button
                    type="button"
                    onClick={() => {
                      setStatusFilter("")
                      setPage(1)
                    }}
                  >
                    Xem tất cả đơn hàng
                  </Button>
                )}
              </div>
            </>
          ) : statusFilter ? (
            <>
              <h2 className="font-serif text-lg font-bold">
                Chưa có đơn hàng ở trạng thái {orderStatusLabel(statusFilter)}
              </h2>
              <p className="mt-1 text-sm text-muted-foreground">
                Bạn có thể chuyển sang tab khác để xem các đơn hàng còn lại.
              </p>
              <Button
                type="button"
                variant="outline"
                className="mt-5"
                onClick={() => {
                  setStatusFilter("")
                  setPage(1)
                }}
              >
                Xem tất cả đơn hàng
              </Button>
            </>
          ) : (
            <>
              <h2 className="font-serif text-lg font-bold">Chưa có đơn hàng nào</h2>
              <p className="mt-1 text-sm text-muted-foreground">
                Các đơn hàng đã đặt sẽ hiển thị đầy đủ tại đây.
              </p>
              <Button asChild className="mt-5">
                <Link to="/">Khám phá sản phẩm</Link>
              </Button>
            </>
          )}
        </div>
      ) : (
        <div className="space-y-4">
          {orders.map((order) => {
            const statusMeta = getOrderStatusMeta(order.status, order.paymentStatus)
            const orderDate = formatOrderDateTime(order.createdAt)
            const totalUnits = order.items.reduce((sum, item) => sum + item.quantity, 0)
            return (
              <article
                key={order.orderId}
                className="overflow-hidden rounded-2xl border bg-card shadow-2xs transition-colors hover:border-primary/30"
              >
                <div className="flex flex-wrap items-center justify-between gap-2 border-b bg-surface-warm/45 px-5 py-3.5">
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                    <Link
                      to={`/don-hang/${encodeURIComponent(order.orderId)}`}
                      className="font-mono text-sm font-bold text-foreground hover:text-primary"
                    >
                      {order.orderCode}
                    </Link>
                    {orderDate && (
                      <span className="inline-flex items-center gap-1 text-xs text-muted-foreground">
                        <Clock className="size-3.5" />
                        {orderDate}
                      </span>
                    )}
                    <span className="inline-flex items-center gap-1 text-xs text-muted-foreground">
                      <CreditCard className="size-3.5" />
                      {order.paymentMethod === "MOMO" ? "Ví MoMo" : "Thanh toán COD"}
                    </span>
                    {order.shippingCarrier && (
                      <span className="inline-flex items-center gap-1 text-xs text-muted-foreground">
                        <Truck className="size-3.5 text-primary" />
                        {order.shippingCarrier}
                        {order.trackingNumber ? ` • ${order.trackingNumber}` : ""}
                      </span>
                    )}
                  </div>
                  <Badge variant="outline" className={statusMeta.className}>
                    {statusMeta.label}
                  </Badge>
                </div>

                <div className="divide-y px-2 py-1 sm:px-3">
                  {order.items.map((item, idx) => {
                    const snapshotPath = buildOrderItemSnapshotPath(order.orderId, item)
                    return (
                      <Link
                        key={item.itemId || item.cartItemId || `${order.orderId}-${item.skuId}-${idx}`}
                        to={snapshotPath}
                        className="group flex items-center gap-3.5 rounded-xl px-2.5 py-3 transition-colors hover:bg-surface-warm/80"
                      >
                        <div className="size-16 shrink-0 overflow-hidden rounded-xl border bg-muted">
                          <OrderItemThumb item={item} />
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-2">
                            <p className="truncate text-sm font-semibold text-foreground group-hover:text-primary">
                              {item.expectedName}
                            </p>
                          </div>
                          <p className="mt-0.5 text-xs text-muted-foreground">
                            {item.variantLabel ? `Phân loại: ${item.variantLabel} • ` : ""}
                            {formatVND(item.unitPrice)} × {item.quantity}
                          </p>
                          <span className="mt-1 inline-flex items-center gap-1 text-[11px] font-medium text-primary/90">
                            <History className="size-3" />
                            Xem bản chụp lúc đặt
                            <ChevronRight className="size-3 transition-transform group-hover:translate-x-0.5" />
                          </span>
                        </div>
                        <div className="shrink-0 text-right text-sm font-bold text-foreground tabular-nums">
                          {formatVND(item.lineTotal || item.unitPrice * item.quantity)}
                        </div>
                      </Link>
                    )
                  })}
                </div>

                <div className="flex flex-wrap items-center justify-between gap-3 border-t bg-muted/20 px-5 py-3.5">
                  <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                    <span className="text-xs text-muted-foreground">
                      {totalUnits} sản phẩm • Tổng thanh toán:
                    </span>
                    <span className="text-base font-extrabold text-commerce tabular-nums">
                      {formatVND(order.totalAmount)}
                    </span>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {order.status === "PENDING_PAYMENT" && order.payUrl && (
                      <Button size="sm" asChild>
                        <a href={order.payUrl}>
                          Thanh toán MoMo
                          <ExternalLink className="ml-1 size-3.5" />
                        </a>
                      </Button>
                    )}
                    {isCustomerCancellable(order.status) && (
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        disabled={cancellingId === order.orderId}
                        onClick={() => void handleCancelOrder(order.orderId)}
                      >
                        {cancellingId === order.orderId ? "Đang hủy..." : "Hủy đơn"}
                      </Button>
                    )}
                    <Button size="sm" variant="secondary" asChild>
                      <Link to={`/don-hang/${encodeURIComponent(order.orderId)}`}>Xem chi tiết</Link>
                    </Button>
                  </div>
                </div>
              </article>
            )
          })}

          {totalPages > 1 && (
            <div className="flex items-center justify-center gap-3 pt-4">
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={page <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
              >
                Trang trước
              </Button>
              <span className="text-sm text-muted-foreground tabular-nums">
                Trang {page} / {totalPages}
              </span>
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={page >= totalPages}
                onClick={() => setPage((p) => p + 1)}
              >
                Trang sau
              </Button>
            </div>
          )}
        </div>
      )}
    </main>
  )
}
