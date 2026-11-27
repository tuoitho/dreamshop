import { act, render, screen, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { NotificationBell } from "./notification-bell"

const apiMocks = vi.hoisted(() => ({
  listNotifications: vi.fn(),
  markNotificationRead: vi.fn(),
  markAllNotificationsRead: vi.fn(),
  createNotificationWSTicket: vi.fn(),
  buildNotificationWSUrl: vi.fn((path: string, ticket: string) => `ws://localhost:8000${path}?ticket=${ticket}`),
}))

vi.mock("@/lib/api", () => apiMocks)

class FakeWebSocket {
  static instances: FakeWebSocket[] = []
  url: string
  onopen: (() => void) | null = null
  onmessage: ((event: { data: string }) => void) | null = null
  onclose: (() => void) | null = null
  onerror: (() => void) | null = null
  closed = false

  constructor(url: string) {
    this.url = url
    FakeWebSocket.instances.push(this)
  }

  close() {
    this.closed = true
  }
}

function LocationProbe() {
  const location = useLocation()
  return <div data-testid="loc">{location.pathname}</div>
}

describe("NotificationBell", () => {
  const originalWS = globalThis.WebSocket

  beforeEach(() => {
    FakeWebSocket.instances = []
    vi.stubGlobal("WebSocket", FakeWebSocket)
    apiMocks.listNotifications.mockReset()
    apiMocks.markNotificationRead.mockReset()
    apiMocks.markAllNotificationsRead.mockReset()
    apiMocks.createNotificationWSTicket.mockReset()
  })

  afterEach(() => {
    vi.stubGlobal("WebSocket", originalWS)
  })

  it("renders unread badge, marks read, and receives live WebSocket notification", async () => {
    const initialItem = {
      id: "n-1",
      audience: "CUSTOMER",
      eventType: "OrderDelivered",
      severity: "SUCCESS",
      title: "Giao thành công #ORD-01 — Đánh giá ngay!",
      body: "Hãy chia sẻ trải nghiệm của bạn.",
      actionUrl: "/don-hang/ord-1",
      referenceType: "ORDER",
      referenceId: "ord-1",
      read: false,
      createdAt: new Date().toISOString(),
    }

    apiMocks.listNotifications.mockResolvedValue({
      items: [initialItem],
      page: 1,
      pageSize: 20,
      totalItems: 1,
      totalPages: 1,
      unreadCount: 1,
    })
    apiMocks.createNotificationWSTicket.mockResolvedValue({
      ticket: "tk-1",
      expiresInSeconds: 30,
      wsPath: "/api/v1/ws/notifications",
    })
    apiMocks.markNotificationRead.mockResolvedValue({
      notification: { ...initialItem, read: true },
      unreadCount: 0,
    })

    render(
      <MemoryRouter initialEntries={["/"]}>
        <NotificationBell enabled />
        <Routes>
          <Route path="*" element={<LocationProbe />} />
        </Routes>
      </MemoryRouter>
    )

    expect(await screen.findByTestId("notification-unread-badge")).toHaveTextContent("1")

    await waitFor(() => expect(FakeWebSocket.instances).toHaveLength(1))
    const ws = FakeWebSocket.instances[0]!
    act(() => {
      ws.onopen?.()
      ws.onmessage?.({
        data: JSON.stringify({
          event: "notification",
          unreadCount: 2,
          notification: {
            id: "n-2",
            audience: "CUSTOMER",
            eventType: "OrderShipping",
            severity: "INFO",
            title: "Đơn hàng #ORD-02 đang được giao",
            body: "GHN đã nhận hàng",
            actionUrl: "/don-hang/ord-2",
            referenceType: "ORDER",
            referenceId: "ord-2",
            read: false,
            createdAt: new Date().toISOString(),
          },
        }),
      })
    })

    expect(await screen.findByTestId("notification-unread-badge")).toHaveTextContent("2")

    await userEvent.click(screen.getByTestId("notification-bell-trigger"))
    expect(await screen.findByText("Đơn hàng #ORD-02 đang được giao")).toBeInTheDocument()
    expect(screen.getByTestId("notification-live-indicator")).toBeInTheDocument()

    await userEvent.click(screen.getByTestId("notification-item-n-1"))
    await waitFor(() => expect(apiMocks.markNotificationRead).toHaveBeenCalledWith("n-1"))
    expect(screen.getByTestId("loc")).toHaveTextContent("/don-hang/ord-1")
  })

  it("renders nothing when disabled", () => {
    render(
      <MemoryRouter>
        <NotificationBell enabled={false} />
      </MemoryRouter>
    )
    expect(screen.queryByTestId("notification-bell-trigger")).not.toBeInTheDocument()
    expect(apiMocks.listNotifications).not.toHaveBeenCalled()
  })

  it("caps popover preview at 8 items and navigates to /thong-bao via view-all link", async () => {
    const tenItems = Array.from({ length: 10 }, (_, idx) => ({
      id: `n-${idx + 1}`,
      audience: "CUSTOMER",
      eventType: "OrderPlaced",
      severity: "INFO",
      title: `Thông báo #${idx + 1}`,
      body: "Chi tiết đơn hàng",
      actionUrl: `/don-hang/ord-${idx + 1}`,
      referenceType: "ORDER",
      referenceId: `ord-${idx + 1}`,
      read: false,
      createdAt: new Date().toISOString(),
    }))
    apiMocks.listNotifications.mockResolvedValue({
      items: tenItems,
      page: 1,
      pageSize: 20,
      totalItems: 10,
      totalPages: 1,
      unreadCount: 10,
    })
    apiMocks.createNotificationWSTicket.mockResolvedValue({
      ticket: "tk-cap",
      expiresInSeconds: 30,
      wsPath: "/api/v1/ws/notifications",
    })

    render(
      <MemoryRouter initialEntries={["/"]}>
        <NotificationBell enabled />
        <Routes>
          <Route path="*" element={<LocationProbe />} />
        </Routes>
      </MemoryRouter>
    )

    expect(await screen.findByTestId("notification-unread-badge")).toHaveTextContent("10")
    await userEvent.click(screen.getByTestId("notification-bell-trigger"))
    expect(await screen.findByTestId("notification-item-n-8")).toBeInTheDocument()
    expect(screen.queryByTestId("notification-item-n-9")).not.toBeInTheDocument()

    await userEvent.click(screen.getByTestId("notification-view-all"))
    expect(await screen.findByTestId("loc")).toHaveTextContent("/thong-bao")
  })
})
