import { render, screen, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom"
import { beforeEach, describe, expect, it, vi } from "vitest"
import { NotificationsPage } from "./notifications-page"

const apiMocks = vi.hoisted(() => ({
  listAdminNotifications: vi.fn(),
  markAdminNotificationRead: vi.fn(),
  markAllAdminNotificationsRead: vi.fn(),
}))

vi.mock("@/lib/api", () => apiMocks)

function LocationProbe() {
  const location = useLocation()
  return <div data-testid="loc">{location.pathname + location.search}</div>
}

describe("Admin NotificationsPage", () => {
  beforeEach(() => {
    apiMocks.listAdminNotifications.mockReset()
    apiMocks.markAdminNotificationRead.mockReset()
    apiMocks.markAllAdminNotificationsRead.mockReset()
  })

  it("filters alerts by severity and unread, marks read, and deep-links to /orders?orderId=...", async () => {
    const criticalAlert = {
      id: "adm-1",
      audience: "ADMIN",
      eventType: "PaymentRefundFailed",
      severity: "CRITICAL",
      title: "Hoàn tiền MoMo thất bại #ORD-09",
      body: "MoMo 503",
      actionUrl: "/orders?orderId=ord-9",
      referenceType: "ORDER",
      referenceId: "ord-9",
      read: false,
      createdAt: "2026-11-27T05:10:00Z",
    }
    const warningAlert = {
      id: "adm-2",
      audience: "ADMIN",
      eventType: "OrderDeliveryFailed",
      severity: "WARNING",
      title: "Giao hàng thất bại #ORD-10",
      body: "Không liên hệ được",
      actionUrl: "/orders?orderId=ord-10",
      referenceType: "ORDER",
      referenceId: "ord-10",
      read: true,
      readAt: "2026-11-27T05:12:00Z",
      createdAt: "2026-11-27T05:00:00Z",
    }

    apiMocks.listAdminNotifications.mockImplementation(
      async (params?: { unreadOnly?: boolean; severity?: string }) => {
        let items = [criticalAlert, warningAlert]
        if (params?.unreadOnly) items = items.filter((i) => !i.read)
        if (params?.severity) items = items.filter((i) => i.severity === params.severity)
        return {
          items,
          page: 1,
          pageSize: 20,
          totalItems: items.length,
          totalPages: 1,
          unreadCount: 1,
        }
      }
    )
    apiMocks.markAdminNotificationRead.mockResolvedValue({
      notification: { ...criticalAlert, read: true, readAt: "2026-11-27T05:15:00Z" },
      unreadCount: 0,
    })

    render(
      <MemoryRouter initialEntries={["/notifications"]}>
        <Routes>
          <Route path="/notifications" element={<NotificationsPage />} />
          <Route path="*" element={<LocationProbe />} />
        </Routes>
      </MemoryRouter>
    )

    expect(await screen.findByText("Hoàn tiền MoMo thất bại #ORD-09")).toBeInTheDocument()
    expect(screen.getByText("Giao hàng thất bại #ORD-10")).toBeInTheDocument()

    await userEvent.click(screen.getByTestId("admin-notifications-severity-CRITICAL"))
    await waitFor(() =>
      expect(apiMocks.listAdminNotifications).toHaveBeenCalledWith(
        expect.objectContaining({ severity: "CRITICAL", page: 1 }),
        expect.anything()
      )
    )
    expect(screen.queryByText("Giao hàng thất bại #ORD-10")).not.toBeInTheDocument()

    await userEvent.click(screen.getByRole("button", { name: /Mở đơn hàng/i }))
    await waitFor(() => expect(apiMocks.markAdminNotificationRead).toHaveBeenCalledWith("adm-1"))
    expect(await screen.findByTestId("loc")).toHaveTextContent("/orders?orderId=ord-9")
  })
})
