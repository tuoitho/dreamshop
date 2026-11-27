import {
  AlertOctagon,
  AlertTriangle,
  Bell,
  CheckCheck,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  Info,
  RefreshCw,
} from "lucide-react"
import { useCallback, useEffect, useRef, useState } from "react"
import { useNavigate } from "react-router-dom"
import { toast } from "sonner"
import { Button } from "@/components/ui/button"
import { Card, CardContent } from "@/components/ui/card"
import {
  ADMIN_NOTIFICATION_RECEIVED_EVENT,
  ADMIN_NOTIFICATIONS_CHANGED_EVENT,
  notifyAdminNotificationsChanged,
} from "@/hooks/use-admin-notifications"
import {
  listAdminNotifications,
  markAdminNotificationRead,
  markAllAdminNotificationsRead,
} from "@/lib/api"
import { resolveErrorMessage } from "@/lib/error-messages"
import { formatDateTime } from "@/lib/format"
import type { AdminNotificationItem, AdminNotificationPage } from "@/lib/types"
import { cn } from "@/lib/utils"

const PAGE_SIZE = 20

const SEVERITY_OPTIONS = [
  { value: "", label: "Tất cả mức độ" },
  { value: "CRITICAL", label: "CRITICAL" },
  { value: "WARNING", label: "WARNING" },
  { value: "INFO", label: "INFO" },
] as const

function SeverityPill({ severity }: { severity: string }) {
  if (severity === "CRITICAL") {
    return (
      <span className="inline-flex items-center gap-1 rounded-md bg-rose-500/15 px-2 py-0.5 font-mono text-[11px] font-semibold text-rose-700">
        <AlertOctagon className="size-3" />
        CRITICAL
      </span>
    )
  }
  if (severity === "WARNING") {
    return (
      <span className="inline-flex items-center gap-1 rounded-md bg-amber-500/15 px-2 py-0.5 font-mono text-[11px] font-semibold text-amber-700">
        <AlertTriangle className="size-3" />
        WARNING
      </span>
    )
  }
  return (
    <span className="inline-flex items-center gap-1 rounded-md bg-slate-500/15 px-2 py-0.5 font-mono text-[11px] font-semibold text-slate-700">
      <Info className="size-3" />
      INFO
    </span>
  )
}

export function NotificationsPage() {
  const navigate = useNavigate()
  const [readFilter, setReadFilter] = useState<"all" | "unread">("all")
  const [severity, setSeverity] = useState<string>("")
  const [page, setPage] = useState(1)
  const [data, setData] = useState<AdminNotificationPage | null>(null)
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
      const res = await listAdminNotifications(
        {
          page,
          pageSize: PAGE_SIZE,
          unreadOnly: readFilter === "unread",
          severity: severity || undefined,
        },
        controller.signal
      )
      if (controller.signal.aborted) return
      setData(res)
    } catch (error) {
      if (!controller.signal.aborted) {
        setErrorMessage(resolveErrorMessage(error))
      }
    } finally {
      if (!controller.signal.aborted) {
        setLoading(false)
      }
    }
  }, [page, readFilter, severity])

  useEffect(() => {
    void load()
    return () => {
      abortRef.current?.abort()
    }
  }, [load])

  useEffect(() => {
    const onLiveAlert = () => {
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
    window.addEventListener(ADMIN_NOTIFICATION_RECEIVED_EVENT, onLiveAlert)
    window.addEventListener(ADMIN_NOTIFICATIONS_CHANGED_EVENT, onBellChange)
    return () => {
      window.removeEventListener(ADMIN_NOTIFICATION_RECEIVED_EVENT, onLiveAlert)
      window.removeEventListener(ADMIN_NOTIFICATIONS_CHANGED_EVENT, onBellChange)
    }
  }, [load, page])

  async function handleMarkRead(item: AdminNotificationItem, shouldNavigate: boolean) {
    if (!item.read) {
      try {
        const res = await markAdminNotificationRead(item.id)
        notifyAdminNotificationsChanged("page")
        if (readFilter === "unread") {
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
      } catch (error) {
        if (!shouldNavigate) {
          toast.error(resolveErrorMessage(error))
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
      const res = await markAllAdminNotificationsRead()
      const now = new Date().toISOString()
      setData((prev) => {
        if (!prev) return prev
        return {
          ...prev,
          items:
            readFilter === "unread"
              ? []
              : prev.items.map((n) => (n.read ? n : { ...n, read: true, readAt: now })),
          unreadCount: res.unreadCount,
          totalItems: readFilter === "unread" ? 0 : prev.totalItems,
          totalPages: readFilter === "unread" ? 0 : prev.totalPages,
        }
      })
      notifyAdminNotificationsChanged()
    } catch {
      // Error toast handled by interceptor
    } finally {
      setBusyAll(false)
    }
  }

  const items = data?.items ?? []
  const unreadCount = data?.unreadCount ?? 0

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="grid size-10 place-items-center rounded-xl bg-rose-500/10 text-rose-600">
            <Bell className="size-5" />
          </div>
          <div>
            <h1 className="font-display text-xl font-bold tracking-tight text-foreground">
              Trung tâm thông báo & Cảnh báo
            </h1>
            <p className="mt-0.5 text-xs text-muted-foreground">
              Theo dõi các cảnh báo giao hàng thất bại, thanh toán và hoàn tiền MoMo cần can thiệp.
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
            <RefreshCw className={cn("size-3.5", loading && "animate-spin")} />
            <span>Làm mới</span>
          </Button>
          {unreadCount > 0 && (
            <Button
              type="button"
              size="sm"
              data-testid="admin-notifications-page-mark-all-read"
              disabled={busyAll}
              onClick={() => void handleMarkAllRead()}
            >
              <CheckCheck className="size-3.5" />
              <span>Đánh dấu tất cả đã đọc ({unreadCount})</span>
            </Button>
          )}
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <button
            type="button"
            data-testid="admin-notifications-filter-all"
            onClick={() => {
              setReadFilter("all")
              setPage(1)
            }}
            className={cn(
              "cursor-pointer rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors",
              readFilter === "all"
                ? "bg-foreground text-background"
                : "bg-muted text-muted-foreground hover:text-foreground"
            )}
          >
            Tất cả
          </button>
          <button
            type="button"
            data-testid="admin-notifications-filter-unread"
            onClick={() => {
              setReadFilter("unread")
              setPage(1)
            }}
            className={cn(
              "inline-flex cursor-pointer items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors",
              readFilter === "unread"
                ? "bg-rose-600 text-white"
                : "bg-muted text-muted-foreground hover:text-foreground"
            )}
          >
            <span>Chưa đọc</span>
            {unreadCount > 0 && (
              <span className="rounded-full bg-white/20 px-1.5 py-0.5 text-[10px] tabular-nums">
                {unreadCount}
              </span>
            )}
          </button>
        </div>

        <div className="flex items-center gap-1.5">
          {SEVERITY_OPTIONS.map((opt) => (
            <button
              key={opt.value || "ALL"}
              type="button"
              data-testid={`admin-notifications-severity-${opt.value || "ALL"}`}
              onClick={() => {
                setSeverity(opt.value)
                setPage(1)
              }}
              className={cn(
                "cursor-pointer rounded-lg border px-2.5 py-1 text-xs font-medium transition-colors",
                severity === opt.value
                  ? "border-primary bg-primary/10 text-primary"
                  : "border-border bg-card text-muted-foreground hover:text-foreground"
              )}
            >
              {opt.label}
            </button>
          ))}
        </div>
      </div>

      <Card className="overflow-hidden">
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
              Đang tải danh sách cảnh báo...
            </div>
          ) : items.length === 0 ? (
            <div className="px-6 py-14 text-center">
              <p className="text-sm font-semibold text-foreground">Không có cảnh báo phù hợp</p>
              <p className="mt-1 text-xs text-muted-foreground">
                Thay đổi bộ lọc hoặc kiểm tra lại sau khi có sự cố đơn hàng / thanh toán.
              </p>
            </div>
          ) : (
            <ul className="divide-y divide-border/70">
              {items.map((item) => (
                <li
                  key={item.id}
                  data-testid={`admin-notifications-page-item-${item.id}`}
                  className={cn(
                    "flex flex-col gap-3 px-5 py-4 sm:flex-row sm:items-start sm:justify-between",
                    !item.read && "bg-rose-500/[0.04]"
                  )}
                >
                  <div className="min-w-0 flex-1 space-y-1.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <SeverityPill severity={item.severity} />
                      <span className="font-mono text-[11px] text-muted-foreground">
                        {item.eventType}
                      </span>
                      <span className="text-[11px] text-muted-foreground">
                        • {formatDateTime(item.createdAt)}
                      </span>
                      {!item.read && (
                        <span className="size-2 rounded-full bg-rose-600" aria-label="Chưa đọc" />
                      )}
                    </div>
                    <h2
                      className={cn(
                        "text-sm text-foreground",
                        !item.read ? "font-semibold" : "font-medium"
                      )}
                    >
                      {item.title}
                    </h2>
                    <p className="text-xs leading-relaxed text-muted-foreground">{item.body}</p>
                  </div>

                  <div className="flex shrink-0 items-center gap-2 sm:self-center">
                    {!item.read && (
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        data-testid={`admin-notifications-page-mark-read-${item.id}`}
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
                        <span>Mở đơn hàng</span>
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
                Trang {data.page} / {data.totalPages} ({data.totalItems} cảnh báo)
              </span>
              <div className="flex items-center gap-1.5">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={page <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                >
                  <ChevronLeft className="size-3.5" />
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
                  <ChevronRight className="size-3.5" />
                </Button>
              </div>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  )
}
