import { act, render, screen, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { AdminNotificationBell } from "./admin-notification-bell"

const apiMocks = vi.hoisted(() => ({
  listAdminNotifications: vi.fn(),
  markAdminNotificationRead: vi.fn(),
  markAllAdminNotificationsRead: vi.fn(),
  createAdminNotificationWSTicket: vi.fn(),
  buildAdminNotificationWSUrl: vi.fn((path: string, ticket: string) => `ws://localhost:8000${path}?ticket=${ticket}`),
}))

vi.mock("@/lib/api", () => apiMocks)

class FakeWebSocket {
  static instances: FakeWebSocket[] = []
  url: string
  onopen: (() => void) | null = null
  onmessage: ((event: { data: string }) => void) | null = null
  onclose: (() => void) | null = null
  onerror: (() => void) | null = null

  constructor(url: string) {
    this.url = url
    FakeWebSocket.instances.push(this)
  }

  close() {}
}

function LocationProbe() {
  const location = useLocation()
  return <div data-testid="loc">{location.pathname + location.search}</div>
}

describe("AdminNotificationBell", () => {
  const originalWS = globalThis.WebSocket

  beforeEach(() => {
    FakeWebSocket.instances = []
    vi.stubGlobal("WebSocket", FakeWebSocket)
    apiMocks.listAdminNotifications.mockReset()
    apiMocks.markAdminNotificationRead.mockReset()
    apiMocks.markAllAdminNotificationsRead.mockReset()
    apiMocks.createAdminNotificationWSTicket.mockReset()
  })

  afterEach(() => {
    vi.stubGlobal("WebSocket", originalWS)
  })

  it("displays CRITICAL operational alerts, receives WebSocket push, and marks all read", async () => {
    const alertItem = {
      id: "adm-1",
      audience: "ADMIN",
      eventType: "PaymentRefundFailed",
      severity: "CRITICAL",
      title: "CẦN XỬ LÝ: Hoàn tiền MoMo thất bại #ORD-09",
      body: "MoMo 503",
      actionUrl: "/orders?orderId=ord-9",
      referenceType: "ORDER",
      referenceId: "ord-9",
      read: false,
      createdAt: new Date().toISOString(),
    }

    apiMocks.listAdminNotifications.mockResolvedValue({
      items: [alertItem],
      page: 1,
      pageSize: 20,
      totalItems: 1,
      totalPages: 1,
      unreadCount: 1,
    })
    apiMocks.createAdminNotificationWSTicket.mockResolvedValue({
      ticket: "adm-tk-1",
      expiresInSeconds: 30,
      wsPath: "/api/v1/ws/notifications",
    })
    apiMocks.markAllAdminNotificationsRead.mockResolvedValue({
      updatedCount: 2,
      unreadCount: 0,
    })

    render(
      <MemoryRouter initialEntries={["/"]}>
        <AdminNotificationBell enabled />
        <Routes>
          <Route path="*" element={<LocationProbe />} />
        </Routes>
      </MemoryRouter>
    )

    expect(await screen.findByTestId("admin-notification-unread-badge")).toHaveTextContent("1")

    await waitFor(() => expect(FakeWebSocket.instances).toHaveLength(1))
    const ws = FakeWebSocket.instances[0]!
    act(() => {
      ws.onopen?.()
      ws.onmessage?.({
        data: JSON.stringify({
          event: "notification",
          unreadCount: 2,
          notification: {
            id: "adm-2",
            audience: "ADMIN",
            eventType: "OrderDeliveryFailed",
            severity: "WARNING",
            title: "Giao hàng thất bại #ORD-10",
            body: "Không liên hệ được người nhận",
            actionUrl: "/orders?orderId=ord-10",
            referenceType: "ORDER",
            referenceId: "ord-10",
            read: false,
            createdAt: new Date().toISOString(),
          },
        }),
      })
    })

    expect(await screen.findByTestId("admin-notification-unread-badge")).toHaveTextContent("2")

    await userEvent.click(screen.getByTestId("admin-notification-bell-trigger"))
    expect(await screen.findByText("CẦN XỬ LÝ: Hoàn tiền MoMo thất bại #ORD-09")).toBeInTheDocument()
    expect(screen.getByText("Giao hàng thất bại #ORD-10")).toBeInTheDocument()
    expect(screen.getByTestId("admin-notification-live-indicator")).toBeInTheDocument()

    await userEvent.click(screen.getByTestId("admin-notification-mark-all-read"))
    await waitFor(() => expect(apiMocks.markAllAdminNotificationsRead).toHaveBeenCalledTimes(1))
    await waitFor(() => expect(screen.queryByTestId("admin-notification-unread-badge")).not.toBeInTheDocument())
  })

  it("hides bell when admin lacks notification.admin.view permission", () => {
    render(
      <MemoryRouter>
        <AdminNotificationBell enabled={false} />
      </MemoryRouter>
    )
    expect(screen.queryByTestId("admin-notification-bell-trigger")).not.toBeInTheDocument()
  })

  it("caps popover preview at 8 alerts and navigates to /notifications via view-all link", async () => {
    const tenAlerts = Array.from({ length: 10 }, (_, idx) => ({
      id: `adm-${idx + 1}`,
      audience: "ADMIN",
      eventType: "OrderDeliveryFailed",
      severity: "WARNING",
      title: `Cảnh báo #${idx + 1}`,
      body: "Chi tiết sự cố",
      actionUrl: `/orders?orderId=ord-${idx + 1}`,
      referenceType: "ORDER",
      referenceId: `ord-${idx + 1}`,
      read: false,
      createdAt: new Date().toISOString(),
    }))
    apiMocks.listAdminNotifications.mockResolvedValue({
      items: tenAlerts,
      page: 1,
      pageSize: 20,
      totalItems: 10,
      totalPages: 1,
      unreadCount: 10,
    })
    apiMocks.createAdminNotificationWSTicket.mockResolvedValue({
      ticket: "adm-tk-cap",
      expiresInSeconds: 30,
      wsPath: "/api/v1/ws/notifications",
    })

    render(
      <MemoryRouter initialEntries={["/"]}>
        <AdminNotificationBell enabled />
        <Routes>
          <Route path="*" element={<LocationProbe />} />
        </Routes>
      </MemoryRouter>
    )

    expect(await screen.findByTestId("admin-notification-unread-badge")).toHaveTextContent("10")
    await userEvent.click(screen.getByTestId("admin-notification-bell-trigger"))
    expect(await screen.findByTestId("admin-notification-item-adm-8")).toBeInTheDocument()
    expect(screen.queryByTestId("admin-notification-item-adm-9")).not.toBeInTheDocument()

    await userEvent.click(screen.getByTestId("admin-notification-view-all"))
    expect(await screen.findByTestId("loc")).toHaveTextContent("/notifications")
  })
})
