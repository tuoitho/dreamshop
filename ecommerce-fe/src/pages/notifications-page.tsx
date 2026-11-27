import {
  AlertTriangle,
  Bell,
  CheckCheck,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  Info,
  Package,
  RefreshCw,
} from "lucide-react"
import { useCallback, useEffect, useRef, useState } from "react"
import { Link, useNavigate } from "react-router-dom"
import { toast } from "sonner"
import { Button } from "@/components/ui/button"
import { Card, CardContent } from "@/components/ui/card"
import {
  NOTIFICATION_RECEIVED_EVENT,
  NOTIFICATIONS_CHANGED_EVENT,
  notifyNotificationsChanged,
} from "@/hooks/use-notifications"
import {
  listNotifications,
  markAllNotificationsRead,
  markNotificationRead,
} from "@/lib/api"
import { resolveErrorMessage } from "@/lib/error-messages"
import type { NotificationItem, NotificationPage } from "@/lib/types"
import { cn } from "@/lib/utils"

const PAGE_SIZE = 20

function formatDateTime(iso: string): string {
  const ts = Date.parse(iso)
  if (Number.isNaN(ts)) return ""
  return new Date(ts).toLocaleString("vi-VN", {
    hour: "2-digit",
    minute: "2-digit",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  })
}

function SeverityIcon({ severity }: { severity: string }) {
  switch (severity) {
    case "SUCCESS":
      return (
        <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-emerald-500/10 text-emerald-600">
          <CheckCircle2 className="size-4" />
        </span>
      )
    case "WARNING":
    case "CRITICAL":
      return (
        <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-amber-500/10 text-amber-600">
          <AlertTriangle className="size-4" />
        </span>
      )
    default:
      return (
        <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-primary/10 text-primary">
          <Info className="size-4" />
        </span>
      )
  }
}

export default function NotificationsPage() {
  const navigate = useNavigate()
  const [filter, setFilter] = useState<"all" | "unread">("all")
  const [page, setPage] = useState(1)
  const [data, setData] = useState<NotificationPage | null>(null)
  const [loading, setLoading] = useState(true)
  const [errorMessage, setErrorMessage] = useState<string | null>(null)
  const [busyAll, setBusyAll] = useState(false)
  const abortRef = useRef<AbortController | null>(null)

  const load = useCallback(async () => {
    abortRef.current?.abort()
    const controller = new AbortController()
    abortRef.current = controller

    setLoading(true)
    setErrorMessage(null)
    try {
      const res = await listNotifications(
        {
          page,
          pageSize: PAGE_SIZE,
          unreadOnly: filter === "unread",
        },
        controller.signal
      )
      if (controller.signal.aborted) return
      setData(res)
    } catch (err) {
      if (!controller.signal.aborted) {
        setErrorMessage(resolveErrorMessage(err))
      }
    } finally {
      if (!controller.signal.aborted) {
        setLoading(false)
      }
    }
  }, [filter, page])

  useEffect(() => {
    void load()
    return () => {
      abortRef.current?.abort()
    }
  }, [load])

  useEffect(() => {
    const onLiveNotification = () => {
      if (page === 1) {
        void load()
      }
    }
    const onBellChange = (event: Event) => {
      const detail = (event as CustomEvent<{ source?: string }>).detail
      if (detail?.source === "bell") {
        void load()
      }
    }
    window.addEventListener(NOTIFICATION_RECEIVED_EVENT, onLiveNotification)
    window.addEventListener(NOTIFICATIONS_CHANGED_EVENT, onBellChange)
    return () => {
      window.removeEventListener(NOTIFICATION_RECEIVED_EVENT, onLiveNotification)
      window.removeEventListener(NOTIFICATIONS_CHANGED_EVENT, onBellChange)
    }
  }, [load, page])

  async function handleMarkRead(item: NotificationItem, shouldNavigate: boolean) {
    if (!item.read) {
      try {
        const res = await markNotificationRead(item.id)
        notifyNotificationsChanged("page")
        if (filter === "unread") {
          const remainingOnPage = (data?.items ?? []).filter((n) => n.id !== item.id).length
          if (remainingOnPage === 0 && page > 1) {
            setPage((p) => Math.max(1, p - 1))
          } else {
            await load()
          }
        } else {
          setData((prev) => {
            if (!prev) return prev
            return {
              ...prev,
              items: prev.items.map((n) => (n.id === item.id ? res.notification : n)),
              unreadCount: res.unreadCount,
            }
          })
        }
      } catch (err) {
        if (!shouldNavigate) {
          toast.error(resolveErrorMessage(err))
        }
      }
    }
    if (shouldNavigate && item.actionUrl) {
      navigate(item.actionUrl)
    }
  }

  async function handleMarkAllRead() {
    if (busyAll) return
    setBusyAll(true)
    try {
      const res = await markAllNotificationsRead()
      const now = new Date().toISOString()
      setData((prev) => {
        if (!prev) return prev
        return {
          ...prev,
          items:
            filter === "unread"
              ? []
              : prev.items.map((n) => (n.read ? n : { ...n, read: true, readAt: now })),
          unreadCount: res.unreadCount,
          totalItems: filter === "unread" ? 0 : prev.totalItems,
          totalPages: filter === "unread" ? 0 : prev.totalPages,
        }
      })
      notifyNotificationsChanged()
    } catch {
      // Error toast handled by interceptor
    } finally {
      setBusyAll(false)
    }
  }

  const items = data?.items ?? []
  const unreadCount = data?.unreadCount ?? 0

  return (
    <div className="mx-auto max-w-4xl px-4 py-8">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="grid size-11 place-items-center rounded-2xl bg-commerce/10 text-commerce">
            <Bell className="size-5" />
          </div>
          <div>
            <h1 className="font-serif text-2xl font-bold tracking-tight text-foreground">
              Thông báo của tôi
            </h1>
            <p className="mt-0.5 text-sm text-muted-foreground">
              Theo dõi cập nhật đơn hàng, thanh toán MoMo và lời nhắc đánh giá sản phẩm.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => void load()}
            disabled={loading}
          >
            <RefreshCw className={cn("size-4", loading && "animate-spin")} />
            <span>Làm mới</span>
          </Button>
          {unreadCount > 0 && (
            <Button
              type="button"
              size="sm"
              data-testid="notifications-page-mark-all-read"
              disabled={busyAll}
              onClick={() => void handleMarkAllRead()}
            >
              <CheckCheck className="size-4" />
              <span>Đánh dấu tất cả đã đọc ({unreadCount})</span>
            </Button>
          )}
        </div>
      </div>

      <div className="mt-6 flex items-center gap-2 border-b border-border pb-3">
        <button
          type="button"
          data-testid="notifications-filter-all"
          onClick={() => {
            setFilter("all")
            setPage(1)
          }}
          className={cn(
            "cursor-pointer rounded-full px-4 py-1.5 text-sm font-medium transition-colors",
            filter === "all"
              ? "bg-primary text-primary-foreground"
              : "bg-muted/70 text-muted-foreground hover:bg-muted hover:text-foreground"
          )}
        >
          Tất cả
        </button>
        <button
          type="button"
          data-testid="notifications-filter-unread"
          onClick={() => {
            setFilter("unread")
            setPage(1)
          }}
          className={cn(
            "inline-flex cursor-pointer items-center gap-1.5 rounded-full px-4 py-1.5 text-sm font-medium transition-colors",
            filter === "unread"
              ? "bg-commerce text-commerce-foreground"
              : "bg-muted/70 text-muted-foreground hover:bg-muted hover:text-foreground"
          )}
        >
          <span>Chưa đọc</span>
          {unreadCount > 0 && (
            <span className="rounded-full bg-background/20 px-1.5 py-0.5 text-xs font-bold tabular-nums">
              {unreadCount}
            </span>
          )}
        </button>
      </div>

      <Card className="mt-5 overflow-hidden">
        <CardContent className="p-0">
          {errorMessage ? (
            <div className="flex flex-col items-center gap-3 px-6 py-12 text-center">
              <p className="text-sm font-medium text-destructive">{errorMessage}</p>
              <Button type="button" variant="outline" size="sm" onClick={() => void load()}>
                Thử lại
              </Button>
            </div>
          ) : loading && items.length === 0 ? (
            <div className="px-6 py-12 text-center text-sm text-muted-foreground">
              Đang tải danh sách thông báo...
            </div>
          ) : items.length === 0 ? (
            <div className="flex flex-col items-center justify-center gap-2 px-6 py-14 text-center">
              <Package className="size-10 text-muted-foreground/40" />
              <p className="text-base font-semibold text-foreground">
                {filter === "unread" ? "Bạn đã đọc hết mọi thông báo" : "Chưa có thông báo nào"}
              </p>
              <p className="max-w-sm text-sm text-muted-foreground">
                {filter === "unread"
                  ? "Chuyển sang tab Tất cả để xem lại lịch sử thông báo trước đây."
                  : "Khi bạn đặt hàng hoặc có cập nhật giao hàng, thông báo sẽ hiển thị tại đây."}
              </p>
              <Button asChild variant="outline" size="sm" className="mt-2">
                <Link to="/don-hang">Xem đơn hàng của tôi</Link>
              </Button>
            </div>
          ) : (
            <ul className="divide-y divide-border/70">
              {items.map((item) => (
                <li
                  key={item.id}
                  data-testid={`notifications-page-item-${item.id}`}
                  className={cn(
                    "flex flex-col gap-3 px-5 py-4 transition-colors sm:flex-row sm:items-start",
                    !item.read && "bg-primary/[0.04]"
                  )}
                >
                  <SeverityIcon severity={item.severity} />
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <h2
                        className={cn(
                          "text-sm text-foreground",
                          !item.read ? "font-semibold" : "font-medium"
                        )}
                      >
                        {item.title}
                      </h2>
                      {!item.read && (
                        <span className="inline-flex items-center rounded-full bg-commerce/15 px-2 py-0.5 text-[11px] font-semibold text-commerce">
                          Mới
                        </span>
                      )}
                    </div>
                    <p className="mt-1 text-sm leading-relaxed text-muted-foreground">
                      {item.body}
                    </p>
                    <p className="mt-1.5 text-xs text-muted-foreground/80">
                      {formatDateTime(item.createdAt)}
                    </p>
                  </div>
                  <div className="flex shrink-0 items-center gap-2 sm:self-center">
                    {!item.read && (
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        data-testid={`notifications-page-mark-read-${item.id}`}
                        onClick={() => void handleMarkRead(item, false)}
                      >
                        Đã đọc
                      </Button>
                    )}
                    {item.actionUrl && (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => void handleMarkRead(item, true)}
                      >
                        <span>Xem chi tiết</span>
                        <ExternalLink className="size-3.5" />
                      </Button>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          )}

          {data && data.totalPages > 1 && (
            <div className="flex items-center justify-between border-t border-border px-5 py-3 text-xs text-muted-foreground">
              <span>
                Trang {data.page} / {data.totalPages} ({data.totalItems} thông báo)
              </span>
              <div className="flex items-center gap-1.5">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={page <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                >
                  <ChevronLeft className="size-4" />
                  Trước
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={page >= data.totalPages}
                  onClick={() => setPage((p) => p + 1)}
                >
                  Sau
                  <ChevronRight className="size-4" />
                </Button>
              </div>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  )
}
