import { ArrowRight, Bell, CheckCheck, CheckCircle2, AlertTriangle, Info, Package } from "lucide-react"
import { DropdownMenu } from "radix-ui"
import { Link, useNavigate } from "react-router-dom"
import { Button } from "@/components/ui/button"
import { useNotifications } from "@/hooks/use-notifications"
import type { NotificationItem } from "@/lib/types"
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
  const diffDays = Math.floor(diffHours / 24)
  if (diffDays < 7) return `${diffDays} ngày trước`
  return new Date(ts).toLocaleDateString("vi-VN")
}

function SeverityIcon({ severity }: { severity: string }) {
  switch (severity) {
    case "SUCCESS":
      return <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-emerald-600" />
    case "WARNING":
    case "CRITICAL":
      return <AlertTriangle className="mt-0.5 size-4 shrink-0 text-amber-600" />
    default:
      return <Info className="mt-0.5 size-4 shrink-0 text-primary" />
  }
}

export function NotificationBell({ enabled }: { enabled: boolean }) {
  const navigate = useNavigate()
  const { items, unreadCount, loading, connected, busy, markRead, markAllRead } = useNotifications(enabled)

  if (!enabled) {
    return null
  }

  function handleSelect(item: NotificationItem) {
    if (!item.read) {
      void markRead(item.id)
    }
    if (item.actionUrl) {
      navigate(item.actionUrl)
    }
  }

  return (
    <DropdownMenu.Root>
      <DropdownMenu.Trigger asChild>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          data-testid="notification-bell-trigger"
          aria-label={unreadCount > 0 ? `Thông báo (${unreadCount} chưa đọc)` : "Thông báo"}
          className="relative rounded-full text-foreground/80 hover:bg-muted hover:text-foreground"
        >
          <Bell className="size-5" />
          {unreadCount > 0 && (
            <span
              data-testid="notification-unread-badge"
              className="absolute -top-0.5 -right-0.5 grid min-w-4 place-items-center rounded-full bg-commerce px-1 text-[0.6rem] font-bold text-commerce-foreground tabular-nums ring-2 ring-background"
            >
              {unreadCount > 99 ? "99+" : unreadCount}
            </span>
          )}
        </Button>
      </DropdownMenu.Trigger>

      <DropdownMenu.Portal>
        <DropdownMenu.Content
          align="end"
          sideOffset={8}
          data-testid="notification-popover"
          className="z-50 w-[360px] max-w-[calc(100vw-2rem)] overflow-hidden rounded-2xl border border-border bg-popover text-popover-foreground shadow-xl"
        >
          <div className="flex items-center justify-between border-b border-border px-4 py-3">
            <div className="flex items-center gap-2">
              <span className="text-sm font-semibold text-foreground">Thông báo</span>
              {connected && (
                <span
                  data-testid="notification-live-indicator"
                  className="inline-flex items-center gap-1 rounded-full bg-emerald-500/10 px-2 py-0.5 text-[10px] font-medium text-emerald-700"
                >
                  <span className="size-1.5 rounded-full bg-emerald-500" />
                  Trực tuyến
                </span>
              )}
            </div>
            {unreadCount > 0 && (
              <button
                type="button"
                disabled={busy}
                data-testid="notification-mark-all-read"
                onClick={(e) => {
                  e.preventDefault()
                  void markAllRead()
                }}
                className="inline-flex cursor-pointer items-center gap-1 text-xs font-medium text-primary hover:underline disabled:opacity-50"
              >
                <CheckCheck className="size-3.5" />
                <span>Đánh dấu tất cả đã đọc</span>
              </button>
            )}
          </div>

          <div className="max-h-[380px] overflow-y-auto divide-y divide-border/60">
            {loading && items.length === 0 ? (
              <div className="px-4 py-8 text-center text-xs text-muted-foreground">
                Đang tải thông báo...
              </div>
            ) : items.length === 0 ? (
              <div className="flex flex-col items-center justify-center gap-2 px-4 py-10 text-center">
                <Package className="size-8 text-muted-foreground/40" />
                <p className="text-sm font-medium text-foreground">Chưa có thông báo nào</p>
                <p className="text-xs text-muted-foreground">
                  Cập nhật đơn hàng, thanh toán và lời nhắc đánh giá sẽ xuất hiện tại đây.
                </p>
              </div>
            ) : (
              items.slice(0, POPOVER_MAX_ITEMS).map((item) => (
                <DropdownMenu.Item
                  key={item.id}
                  data-testid={`notification-item-${item.id}`}
                  onSelect={() => handleSelect(item)}
                  className={cn(
                    "flex cursor-pointer items-start gap-3 px-4 py-3 text-left outline-none transition-colors focus:bg-muted data-[highlighted]:bg-muted",
                    !item.read && "bg-primary/5"
                  )}
                >
                  <SeverityIcon severity={item.severity} />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-start justify-between gap-2">
                      <p className={cn("text-xs leading-snug text-foreground", !item.read && "font-semibold")}>
                        {item.title}
                      </p>
                      {!item.read && (
                        <span
                          aria-label="Chưa đọc"
                          className="mt-1 size-2 shrink-0 rounded-full bg-commerce"
                        />
                      )}
                    </div>
                    <p className="mt-1 line-clamp-2 text-xs leading-relaxed text-muted-foreground">
                      {item.body}
                    </p>
                    <p className="mt-1 text-[11px] text-muted-foreground/80">
                      {formatRelativeTime(item.createdAt)}
                    </p>
                  </div>
                </DropdownMenu.Item>
              ))
            )}
          </div>

          <div className="border-t border-border bg-muted/30 p-2">
            <DropdownMenu.Item asChild>
              <Link
                to="/thong-bao"
                data-testid="notification-view-all"
                className="flex w-full cursor-pointer items-center justify-center gap-1.5 rounded-xl px-3 py-2 text-xs font-semibold text-primary outline-none transition-colors hover:bg-primary/10 focus:bg-primary/10"
              >
                <span>Xem tất cả thông báo</span>
                <ArrowRight className="size-3.5" />
              </Link>
            </DropdownMenu.Item>
          </div>
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  )
}
