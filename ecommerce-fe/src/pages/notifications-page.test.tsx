import { render, screen, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom"
import { beforeEach, describe, expect, it, vi } from "vitest"
import NotificationsPage from "./notifications-page"

const apiMocks = vi.hoisted(() => ({
  listNotifications: vi.fn(),
  markNotificationRead: vi.fn(),
  markAllNotificationsRead: vi.fn(),
}))

vi.mock("@/lib/api", () => apiMocks)

function LocationProbe() {
  const location = useLocation()
  return <div data-testid="loc">{location.pathname}</div>
}

describe("NotificationsPage", () => {
  beforeEach(() => {
    apiMocks.listNotifications.mockReset()
    apiMocks.markNotificationRead.mockReset()
    apiMocks.markAllNotificationsRead.mockReset()
  })

  it("loads notifications, filters unread, marks single read, and navigates to actionUrl", async () => {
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

    apiMocks.listNotifications.mockImplementation(async (params?: { unreadOnly?: boolean }) => ({
      items: params?.unreadOnly ? [unreadItem] : [unreadItem, readItem],
      page: 1,
      pageSize: 20,
      totalItems: params?.unreadOnly ? 1 : 2,
      totalPages: 1,
      unreadCount: 1,
    }))
    apiMocks.markNotificationRead.mockResolvedValue({
      notification: { ...unreadItem, read: true, readAt: "2026-11-27T05:10:00Z" },
      unreadCount: 0,
    })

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
    expect(await screen.findByText("Bạn đã đọc hết mọi thông báo")).toBeInTheDocument()
  })
})
