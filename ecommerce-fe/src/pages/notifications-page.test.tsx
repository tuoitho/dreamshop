import { render, screen, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom"
import { beforeEach, describe, expect, it, vi } from "vitest"
import { NOTIFICATIONS_CHANGED_EVENT } from "@/hooks/use-notifications"
import NotificationsPage from "./notifications-page"

const apiMocks = vi.hoisted(() => ({
  listNotifications: vi.fn(),
  markNotificationRead: vi.fn(),
  markAllNotificationsRead: vi.fn(),
}))

const toastMocks = vi.hoisted(() => ({
  error: vi.fn(),
}))

vi.mock("@/lib/api", () => apiMocks)
vi.mock("sonner", () => ({ toast: toastMocks }))

function LocationProbe() {
  const location = useLocation()
  return <div data-testid="loc">{location.pathname}</div>
}

describe("NotificationsPage", () => {
  beforeEach(() => {
    apiMocks.listNotifications.mockReset()
    apiMocks.markNotificationRead.mockReset()
    apiMocks.markAllNotificationsRead.mockReset()
    toastMocks.error.mockReset()
  })

  it("loads notifications, filters unread, paginates, marks single/all read, syncs bell, and navigates to actionUrl", async () => {
    const unreadItem = {
      id: "n-1",
      audience: "CUSTOMER",
      eventType: "OrderDelivered",
      severity: "SUCCESS",
      title: "Giao thành công #ORD-01",
      body: "Mời bạn đánh giá sản phẩm.",
      actionUrl: "/don-hang/ord-1",
      referenceType: "ORDER",
      referenceId: "ord-1",
      read: false,
      createdAt: "2026-11-27T05:00:00Z",
    }
    const readItem = {
      id: "n-2",
      audience: "CUSTOMER",
      eventType: "OrderConfirmed",
      severity: "INFO",
      title: "Đơn hàng #ORD-00 đã xác nhận",
      body: "Cửa hàng đang chuẩn bị hàng.",
      actionUrl: "/don-hang/ord-0",
      referenceType: "ORDER",
      referenceId: "ord-0",
      read: true,
      readAt: "2026-11-27T04:05:00Z",
      createdAt: "2026-11-27T04:00:00Z",
    }

    let n1Read = false
    apiMocks.listNotifications.mockImplementation(
      async (params?: { page?: number; unreadOnly?: boolean }) => {
        const currentN1 = { ...unreadItem, read: n1Read }
        if (params?.page === 2) {
          return {
            items: [readItem],
            page: 2,
            pageSize: 20,
            totalItems: 21,
            totalPages: 2,
            unreadCount: n1Read ? 0 : 1,
          }
        }
        const items = params?.unreadOnly ? (n1Read ? [] : [currentN1]) : [currentN1, readItem]
        return {
          items,
          page: 1,
          pageSize: 20,
          totalItems: params?.unreadOnly ? items.length : 21,
          totalPages: params?.unreadOnly ? (items.length > 0 ? 1 : 0) : 2,
          unreadCount: n1Read ? 0 : 1,
        }
      }
    )
    apiMocks.markNotificationRead.mockImplementation(async () => {
      n1Read = true
      return {
        notification: { ...unreadItem, read: true, readAt: "2026-11-27T05:10:00Z" },
        unreadCount: 0,
      }
    })
    apiMocks.markAllNotificationsRead.mockImplementation(async () => {
      n1Read = true
      return { updatedCount: 1, unreadCount: 0 }
    })

    const syncSpy = vi.fn()
    window.addEventListener(NOTIFICATIONS_CHANGED_EVENT, syncSpy)
    try {
      render(
        <MemoryRouter initialEntries={["/thong-bao"]}>
          <Routes>
            <Route path="/thong-bao" element={<NotificationsPage />} />
            <Route path="*" element={<LocationProbe />} />
          </Routes>
        </MemoryRouter>
      )

      expect(await screen.findByText("Giao thành công #ORD-01")).toBeInTheDocument()
      expect(screen.getByText("Đơn hàng #ORD-00 đã xác nhận")).toBeInTheDocument()

      // Pagination forward & back
      await userEvent.click(screen.getByRole("button", { name: /Sau/i }))
      await waitFor(() =>
        expect(apiMocks.listNotifications).toHaveBeenCalledWith(
          expect.objectContaining({ page: 2, unreadOnly: false }),
          expect.anything()
        )
      )
      await userEvent.click(screen.getByRole("button", { name: /Trước/i }))
      await waitFor(() =>
        expect(apiMocks.listNotifications).toHaveBeenCalledWith(
          expect.objectContaining({ page: 1, unreadOnly: false }),
          expect.anything()
        )
      )

      // Unread filter + mark single read refreshes list and emits bell sync event
      await userEvent.click(screen.getByTestId("notifications-filter-unread"))
      await waitFor(() =>
        expect(apiMocks.listNotifications).toHaveBeenCalledWith(
          expect.objectContaining({ unreadOnly: true, page: 1 }),
          expect.anything()
        )
      )
      expect(screen.queryByText("Đơn hàng #ORD-00 đã xác nhận")).not.toBeInTheDocument()

      await userEvent.click(screen.getByTestId("notifications-page-mark-read-n-1"))
      await waitFor(() => expect(apiMocks.markNotificationRead).toHaveBeenCalledWith("n-1"))
      expect(syncSpy).toHaveBeenCalled()
      expect(await screen.findByText("Bạn đã đọc hết mọi thông báo")).toBeInTheDocument()

      // Switch back to all and navigate via "Xem chi tiết"
      await userEvent.click(screen.getByTestId("notifications-filter-all"))
      expect(await screen.findByText("Giao thành công #ORD-01")).toBeInTheDocument()
      await userEvent.click(screen.getAllByRole("button", { name: /Xem chi tiết/i })[0]!)
      expect(await screen.findByTestId("loc")).toHaveTextContent("/don-hang/ord-1")
    } finally {
      window.removeEventListener(NOTIFICATIONS_CHANGED_EVENT, syncSpy)
    }
  })

  it("shows error toast when single mark-read fails and marks all read cleanly", async () => {
    const unreadItem = {
      id: "n-err",
      audience: "CUSTOMER",
      eventType: "OrderPlaced",
      severity: "INFO",
      title: "Đặt hàng #ORD-99",
      body: "Chi tiết",
      actionUrl: "/don-hang/ord-99",
      referenceType: "ORDER",
      referenceId: "ord-99",
      read: false,
      createdAt: "2026-11-27T05:00:00Z",
    }
    apiMocks.listNotifications.mockResolvedValue({
      items: [unreadItem],
      page: 1,
      pageSize: 20,
      totalItems: 1,
      totalPages: 1,
      unreadCount: 1,
    })
    apiMocks.markNotificationRead.mockRejectedValue(new Error("Service unavailable"))
    apiMocks.markAllNotificationsRead.mockResolvedValue({ updatedCount: 1, unreadCount: 0 })

    render(
      <MemoryRouter initialEntries={["/thong-bao"]}>
        <NotificationsPage />
      </MemoryRouter>
    )

    expect(await screen.findByText("Đặt hàng #ORD-99")).toBeInTheDocument()
    await userEvent.click(screen.getByTestId("notifications-page-mark-read-n-err"))
    await waitFor(() => expect(toastMocks.error).toHaveBeenCalledTimes(1))

    await userEvent.click(screen.getByTestId("notifications-page-mark-all-read"))
    await waitFor(() => expect(apiMocks.markAllNotificationsRead).toHaveBeenCalledTimes(1))
    expect(screen.queryByTestId("notifications-page-mark-all-read")).not.toBeInTheDocument()
  })
})
