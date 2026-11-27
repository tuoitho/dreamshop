import { useCallback, useEffect, useRef, useState } from "react"
import { toast } from "sonner"
import {
  buildAdminNotificationWSUrl,
  createAdminNotificationWSTicket,
  listAdminNotifications,
  markAdminNotificationRead,
  markAllAdminNotificationsRead,
} from "@/lib/api"
import type { AdminNotificationItem, AdminNotificationWSFrame } from "@/lib/types"

const RECONNECT_DELAYS_MS = [2000, 5000, 10000, 20000, 30000]
export const ADMIN_NOTIFICATIONS_CHANGED_EVENT = "dreamshop:admin-notifications-changed"
export const ADMIN_NOTIFICATION_RECEIVED_EVENT = "dreamshop:admin-notification-received"

export function notifyAdminNotificationsChanged(source: "page" | "bell" = "page") {
  window.dispatchEvent(new CustomEvent(ADMIN_NOTIFICATIONS_CHANGED_EVENT, { detail: { source } }))
}

export function useAdminNotifications(enabled: boolean) {
  const [items, setItems] = useState<AdminNotificationItem[]>([])
  const [unreadCount, setUnreadCount] = useState(0)
  const [loading, setLoading] = useState(false)
  const [connected, setConnected] = useState(false)
  const [busy, setBusy] = useState(false)

  const wsRef = useRef<WebSocket | null>(null)
  const reconnectTimerRef = useRef<number | null>(null)
  const reconnectAttemptRef = useRef(0)
  const mountedRef = useRef(true)

  const refresh = useCallback(async (signal?: AbortSignal) => {
    if (!enabled) return
    setLoading(true)
    try {
      const page = await listAdminNotifications({ page: 1, pageSize: 20 }, signal)
      if (!mountedRef.current || signal?.aborted) return
      setItems(page.items ?? [])
      setUnreadCount(page.unreadCount ?? 0)
    } catch {
      // Keep admin console operational even if notification-service is restarting.
    } finally {
      if (mountedRef.current && !signal?.aborted) {
        setLoading(false)
      }
    }
  }, [enabled])

  useEffect(() => {
    mountedRef.current = true
    if (!enabled) {
      setItems([])
      setUnreadCount(0)
      setConnected(false)
      if (reconnectTimerRef.current !== null) {
        window.clearTimeout(reconnectTimerRef.current)
        reconnectTimerRef.current = null
      }
      wsRef.current?.close()
      wsRef.current = null
      return
    }

    const controller = new AbortController()
    void refresh(controller.signal)

    let disposed = false

    const scheduleReconnect = () => {
      if (disposed || !mountedRef.current) return
      const delay = RECONNECT_DELAYS_MS[Math.min(reconnectAttemptRef.current, RECONNECT_DELAYS_MS.length - 1)]!
      reconnectAttemptRef.current += 1
      reconnectTimerRef.current = window.setTimeout(() => {
        if (!disposed) {
          void connectWebSocket(true)
        }
      }, delay)
    }

    const connectWebSocket = async (isReconnect: boolean) => {
      if (disposed || typeof WebSocket === "undefined") return
      try {
        const ticketRes = await createAdminNotificationWSTicket()
        if (disposed || !ticketRes?.ticket) return
        const wsUrl = buildAdminNotificationWSUrl(ticketRes.wsPath || "/api/v1/ws/notifications", ticketRes.ticket)
        const ws = new WebSocket(wsUrl)
        wsRef.current = ws

        ws.onopen = () => {
          if (disposed) {
            ws.close()
            return
          }
          reconnectAttemptRef.current = 0
          setConnected(true)
          if (isReconnect) {
            void refresh()
          }
        }

        ws.onmessage = (event) => {
          if (disposed) return
          try {
            const frame = JSON.parse(String(event.data)) as AdminNotificationWSFrame
            if (frame.event === "connected" && typeof frame.unreadCount === "number") {
              setUnreadCount(frame.unreadCount)
              return
            }
            if (frame.event === "notification" && frame.notification) {
              const incoming = frame.notification
              setItems((prev) => [incoming, ...prev.filter((n) => n.id !== incoming.id)].slice(0, 50))
              if (typeof frame.unreadCount === "number") {
                setUnreadCount(frame.unreadCount)
              } else {
                setUnreadCount((c) => c + 1)
              }
              window.dispatchEvent(new CustomEvent(ADMIN_NOTIFICATION_RECEIVED_EVENT, { detail: incoming }))
              if (incoming.severity === "CRITICAL") {
                toast.error(incoming.title, { description: incoming.body })
              } else if (incoming.severity === "WARNING") {
                toast.warning(incoming.title, { description: incoming.body })
              } else {
                toast.info(incoming.title, { description: incoming.body })
              }
            }
          } catch {
            // Ignore malformed frames.
          }
        }

        ws.onclose = () => {
          if (wsRef.current === ws) {
            wsRef.current = null
          }
          if (!disposed) {
            setConnected(false)
            scheduleReconnect()
          }
        }

        ws.onerror = () => {
          ws.close()
        }
      } catch {
        if (!disposed) {
          setConnected(false)
          scheduleReconnect()
        }
      }
    }

    void connectWebSocket(false)

    const onExternalChange = (event: Event) => {
      const detail = (event as CustomEvent<{ source?: string }>).detail
      if (detail?.source === "bell") return
      void refresh()
    }
    window.addEventListener(ADMIN_NOTIFICATIONS_CHANGED_EVENT, onExternalChange)

    return () => {
      disposed = true
      mountedRef.current = false
      controller.abort()
      window.removeEventListener(ADMIN_NOTIFICATIONS_CHANGED_EVENT, onExternalChange)
      if (reconnectTimerRef.current !== null) {
        window.clearTimeout(reconnectTimerRef.current)
        reconnectTimerRef.current = null
      }
      wsRef.current?.close()
      wsRef.current = null
    }
  }, [enabled, refresh])

  const markRead = useCallback(async (id: string) => {
    setItems((prev) =>
      prev.map((item) => (item.id === id ? { ...item, read: true, readAt: item.readAt ?? new Date().toISOString() } : item))
    )
    setUnreadCount((c) => Math.max(0, c - 1))
    try {
      const res = await markAdminNotificationRead(id)
      if (!mountedRef.current) return
      setItems((prev) => prev.map((item) => (item.id === id ? res.notification : item)))
      setUnreadCount(res.unreadCount)
      notifyAdminNotificationsChanged("bell")
    } catch {
      void refresh()
    }
  }, [refresh])

  const markAllRead = useCallback(async () => {
    if (busy) return
    setBusy(true)
    try {
      const res = await markAllAdminNotificationsRead()
      if (!mountedRef.current) return
      const now = new Date().toISOString()
      setItems((prev) => prev.map((item) => (item.read ? item : { ...item, read: true, readAt: now })))
      setUnreadCount(res.unreadCount)
      notifyAdminNotificationsChanged("bell")
    } catch {
      void refresh()
    } finally {
      if (mountedRef.current) {
        setBusy(false)
      }
    }
  }, [busy, refresh])

  return {
    items,
    unreadCount,
    loading,
    connected,
    busy,
    refresh,
    markRead,
    markAllRead,
  }
}
