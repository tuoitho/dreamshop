import { render, screen, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom"
import { beforeEach, describe, expect, it, vi } from "vitest"
import { ADMIN_NOTIFICATIONS_CHANGED_EVENT } from "@/hooks/use-admin-notifications"
import { NotificationsPage } from "./notifications-page"

const apiMocks = vi.hoisted(() => ({
  listAdminNotifications: vi.fn(),
  markAdminNotificationRead: vi.fn(),
  markAllAdminNotificationsRead: vi.fn(),
}))

const toastMocks = vi.hoisted(() => ({
  error: vi.fn(),
}))

vi.mock("@/lib/api", () => apiMocks)
vi.mock("sonner", () => ({ toast: toastMocks }))

function LocationProbe() {
  const location = useLocation()
  return <div data-testid="loc">{location.pathname + location.search}</div>
}

describe("Admin NotificationsPage", () => {
  beforeEach(() => {
    apiMocks.listAdminNotifications.mockReset()
    apiMocks.markAdminNotificationRead.mockReset()
    apiMocks.markAllAdminNotificationsRead.mockReset()
    toastMocks.error.mockReset()
  })

  it("filters by unread and severity, paginates, syncs bell on mark-read, and deep-links to /orders?orderId=...", async () => {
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
      async (params?: { page?: number; unreadOnly?: boolean; severity?: string }) => {
        if (params?.page === 2) {
          return {
            items: [warningAlert],
            page: 2,
            pageSize: 20,
            totalItems: 21,
            totalPages: 2,
            unreadCount: 1,
          }
        }
        let items = [criticalAlert, warningAlert]
        if (params?.unreadOnly) items = items.filter((i) => !i.read)
        if (params?.severity) items = items.filter((i) => i.severity === params.severity)
        return {
          items,
          page: 1,
          pageSize: 20,
          totalItems: params?.unreadOnly || params?.severity ? items.length : 21,
          totalPages: params?.unreadOnly || params?.severity ? 1 : 2,
          unreadCount: 1,
        }
      }
    )
    apiMocks.markAdminNotificationRead.mockResolvedValue({
      notification: { ...criticalAlert, read: true, readAt: "2026-11-27T05:15:00Z" },
      unreadCount: 0,
    })

    const syncSpy = vi.fn()
    window.addEventListener(ADMIN_NOTIFICATIONS_CHANGED_EVENT, syncSpy)
    try {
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

      // Pagination
      await userEvent.click(screen.getByRole("button", { name: /Sau/i }))
      await waitFor(() =>
        expect(apiMocks.listAdminNotifications).toHaveBeenCalledWith(
          expect.objectContaining({ page: 2 }),
          expect.anything()
        )
      )
      await userEvent.click(screen.getByRole("button", { name: /Trước/i }))

      // Unread filter
      await userEvent.click(screen.getByTestId("admin-notifications-filter-unread"))
      await waitFor(() =>
        expect(apiMocks.listAdminNotifications).toHaveBeenCalledWith(
          expect.objectContaining({ unreadOnly: true, page: 1 }),
          expect.anything()
        )
      )
      expect(screen.queryByText("Giao hàng thất bại #ORD-10")).not.toBeInTheDocument()

      // Severity filter
      await userEvent.click(screen.getByTestId("admin-notifications-severity-CRITICAL"))
      await waitFor(() =>
        expect(apiMocks.listAdminNotifications).toHaveBeenCalledWith(
          expect.objectContaining({ severity: "CRITICAL", unreadOnly: true, page: 1 }),
          expect.anything()
        )
      )

      // Open order deep-link marks alert read and emits bell sync event
      await userEvent.click(screen.getByRole("button", { name: /Mở đơn hàng/i }))
      await waitFor(() => expect(apiMocks.markAdminNotificationRead).toHaveBeenCalledWith("adm-1"))
      expect(syncSpy).toHaveBeenCalled()
      expect(await screen.findByTestId("loc")).toHaveTextContent("/orders?orderId=ord-9")
    } finally {
      window.removeEventListener(ADMIN_NOTIFICATIONS_CHANGED_EVENT, syncSpy)
    }
  })

  it("surfaces error toast when single mark-read fails and supports mark-all read", async () => {
    const alert = {
      id: "adm-err",
      audience: "ADMIN",
      eventType: "PaymentFailed",
      severity: "WARNING",
      title: "Thanh toán thất bại #ORD-88",
      body: "Lỗi cổng thanh toán",
      actionUrl: "/orders?orderId=ord-88",
      referenceType: "ORDER",
      referenceId: "ord-88",
      read: false,
      createdAt: "2026-11-27T05:10:00Z",
    }
    apiMocks.listAdminNotifications.mockResolvedValue({
      items: [alert],
      page: 1,
      pageSize: 20,
      totalItems: 1,
      totalPages: 1,
      unreadCount: 1,
    })
    apiMocks.markAdminNotificationRead.mockRejectedValue(new Error("Service unavailable"))
    apiMocks.markAllAdminNotificationsRead.mockResolvedValue({ updatedCount: 1, unreadCount: 0 })

    render(
      <MemoryRouter initialEntries={["/notifications"]}>
        <NotificationsPage />
      </MemoryRouter>
    )

    expect(await screen.findByText("Thanh toán thất bại #ORD-88")).toBeInTheDocument()
    await userEvent.click(screen.getByTestId("admin-notifications-page-mark-read-adm-err"))
    await waitFor(() => expect(toastMocks.error).toHaveBeenCalledTimes(1))

    await userEvent.click(screen.getByTestId("admin-notifications-page-mark-all-read"))
    await waitFor(() => expect(apiMocks.markAllAdminNotificationsRead).toHaveBeenCalledTimes(1))
    expect(screen.queryByTestId("admin-notifications-page-mark-all-read")).not.toBeInTheDocument()
  })
})
