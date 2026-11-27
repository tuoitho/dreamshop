import { AlertOctagon, AlertTriangle, ArrowRight, Bell, CheckCheck, Info } from "lucide-react"
import { useEffect, useRef, useState } from "react"
import { Link, useNavigate } from "react-router-dom"
import { Button } from "@/components/ui/button"
import { useAdminNotifications } from "@/hooks/use-admin-notifications"
import type { AdminNotificationItem } from "@/lib/types"
import { cn } from "@/lib/utils"

const POPOVER_MAX_ITEMS = 8

function formatRelativeTime(iso: string): string {
  const ts = Date.parse(iso)
  if (Number.isNaN(ts)) return ""
  const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000))
  if (diffSec < 60) return "Vừa xong"
  const diffMin = Math.floor(diffSec / 60)
  if (diffMin < 60) return `${diffMin} phút trước`
  const diffHours = Math.floor(diffMin / 60)
  if (diffHours < 24) return `${diffHours} giờ trước`
  return new Date(ts).toLocaleDateString("vi-VN")
}

function AlertBadge({ severity }: { severity: string }) {
  if (severity === "CRITICAL") {
    return (
      <span className="inline-flex items-center gap-1 rounded-md bg-rose-500/15 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-rose-700">
        <AlertOctagon className="size-3" />
        CRITICAL
      </span>
    )
  }
  if (severity === "WARNING") {
    return (
      <span className="inline-flex items-center gap-1 rounded-md bg-amber-500/15 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-amber-700">
        <AlertTriangle className="size-3" />
        WARNING
      </span>
    )
  }
  return (
    <span className="inline-flex items-center gap-1 rounded-md bg-slate-500/15 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-slate-700">
      <Info className="size-3" />
      INFO
    </span>
  )
}

export function AdminNotificationBell({ enabled }: { enabled: boolean }) {
  const navigate = useNavigate()
  const [open, setOpen] = useState(false)
  const containerRef = useRef<HTMLDivElement>(null)
  const { items, unreadCount, loading, connected, busy, markRead, markAllRead } =
    useAdminNotifications(enabled)

  useEffect(() => {
    if (!open) return
    const onPointerDown = (event: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setOpen(false)
      }
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setOpen(false)
      }
    }
    document.addEventListener("mousedown", onPointerDown)
    window.addEventListener("keydown", onKeyDown)
    return () => {
      document.removeEventListener("mousedown", onPointerDown)
      window.removeEventListener("keydown", onKeyDown)
    }
  }, [open])

  if (!enabled) {
    return null
  }

  function handleSelect(item: AdminNotificationItem) {
    if (!item.read) {
      void markRead(item.id)
    }
    setOpen(false)
    if (item.actionUrl) {
      navigate(item.actionUrl)
    }
  }

  return (
    <div ref={containerRef} className="relative">
      <Button
        type="button"
        variant="outline"
        size="icon"
        data-testid="admin-notification-bell-trigger"
        aria-label={unreadCount > 0 ? `Cảnh báo vận hành (${unreadCount} chưa đọc)` : "Cảnh báo vận hành"}
        aria-expanded={open}
        onClick={() => setOpen((prev) => !prev)}
        className="relative size-9 rounded-xl"
      >
        <Bell className="size-4" />
        {unreadCount > 0 && (
          <span
            data-testid="admin-notification-unread-badge"
            className="absolute -top-1 -right-1 grid min-w-4 place-items-center rounded-full bg-rose-600 px-1 text-[10px] font-bold text-white tabular-nums ring-2 ring-card"
          >
            {unreadCount > 99 ? "99+" : unreadCount}
          </span>
        )}
      </Button>

      {open && (
        <div
          role="dialog"
          aria-label="Cảnh báo vận hành"
          data-testid="admin-notification-popover"
          className="absolute top-[calc(100%+8px)] right-0 z-50 w-[390px] max-w-[calc(100vw-2rem)] overflow-hidden rounded-2xl border border-border bg-card text-foreground shadow-xl"
        >
          <div className="flex items-center justify-between border-b border-border px-4 py-3">
            <div className="flex items-center gap-2">
              <span className="text-sm font-semibold">Cảnh báo vận hành</span>
              {connected && (
                <span
                  data-testid="admin-notification-live-indicator"
                  className="inline-flex items-center gap-1 rounded-full bg-emerald-500/10 px-2 py-0.5 text-[10px] font-medium text-emerald-700"
                >
                  <span className="size-1.5 rounded-full bg-emerald-500" />
                  Live
                </span>
              )}
            </div>
            {unreadCount > 0 && (
              <button
                type="button"
                disabled={busy}
                data-testid="admin-notification-mark-all-read"
                onClick={() => void markAllRead()}
                className="inline-flex cursor-pointer items-center gap-1 text-xs font-medium text-primary hover:underline disabled:opacity-50"
              >
                <CheckCheck className="size-3.5" />
                <span>Đánh dấu tất cả đã đọc</span>
              </button>
            )}
          </div>

          <div className="max-h-[400px] overflow-y-auto divide-y divide-border/70">
            {loading && items.length === 0 ? (
              <div className="px-4 py-8 text-center text-xs text-muted-foreground">
                Đang tải cảnh báo...
              </div>
            ) : items.length === 0 ? (
              <div className="px-4 py-10 text-center">
                <p className="text-sm font-medium text-foreground">Không có cảnh báo nào</p>
                <p className="mt-1 text-xs text-muted-foreground">
                  Cảnh báo giao hàng lỗi, thanh toán hoặc hoàn tiền thất bại sẽ hiển thị tại đây.
                </p>
              </div>
            ) : (
              items.slice(0, POPOVER_MAX_ITEMS).map((item) => (
                <button
                  key={item.id}
                  type="button"
                  data-testid={`admin-notification-item-${item.id}`}
                  onClick={() => handleSelect(item)}
                  className={cn(
                    "flex w-full cursor-pointer flex-col gap-1.5 px-4 py-3 text-left transition-colors hover:bg-muted/70",
                    !item.read && "bg-rose-500/[0.04]"
                  )}
                >
                  <div className="flex items-center justify-between gap-2">
                    <AlertBadge severity={item.severity} />
                    <div className="flex items-center gap-2">
                      <span className="text-[11px] text-muted-foreground">
                        {formatRelativeTime(item.createdAt)}
                      </span>
                      {!item.read && (
                        <span
                          aria-label="Chưa đọc"
                          className="size-2 shrink-0 rounded-full bg-rose-600"
                        />
                      )}
                    </div>
                  </div>
                  <p className={cn("text-xs leading-snug text-foreground", !item.read && "font-semibold")}>
                    {item.title}
                  </p>
                  <p className="line-clamp-2 text-xs leading-relaxed text-muted-foreground">
                    {item.body}
                  </p>
                </button>
              ))
            )}
          </div>

          <div className="border-t border-border bg-muted/30 p-2">
            <Link
              to="/notifications"
              data-testid="admin-notification-view-all"
              onClick={() => setOpen(false)}
              className="flex w-full items-center justify-center gap-1.5 rounded-xl px-3 py-2 text-xs font-semibold text-primary transition-colors hover:bg-primary/10"
            >
              <span>Xem tất cả cảnh báo</span>
              <ArrowRight className="size-3.5" />
            </Link>
          </div>
        </div>
      )}
    </div>
  )
}
