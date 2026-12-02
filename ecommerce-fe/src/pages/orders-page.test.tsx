import { beforeEach, describe, expect, it, vi } from "vitest"
import { render, screen, waitFor, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { MemoryRouter, Route, Routes } from "react-router-dom"
import * as api from "@/lib/api"
import type { OrderDetail } from "@/lib/types"
import OrdersPage from "./orders-page"

vi.mock("@/lib/api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/api")>()
  return {
    ...actual,
    listOrders: vi.fn(),
    cancelOrder: vi.fn(),
  }
})

const PENDING_ORDER: OrderDetail = {
  orderId: "ord-pending-1",
  orderCode: "ORD-20261105-PND001",
  userId: "u-1",
  status: "PENDING_PAYMENT",
  paymentMethod: "MOMO",
  paymentStatus: "PENDING",
  shippingAddress: {
    recipientName: "Nguyễn Văn A",
    phone: "0901234567",
    provinceCode: "79",
    provinceName: "TP. Hồ Chí Minh",
    wardCode: "26740",
    wardName: "Phường Bến Nghé",
    addressLine: "1 Lê Duẩn",
  },
  items: [
    {
      itemId: "item-pending-1",
      productId: "dt-1",
      skuId: "dt-1-v1",
      quantity: 1,
      unitPrice: 18990000,
      lineTotal: 18990000,
      expectedName: "Nova X15",
      brand: "Nova",
      categoryName: "Điện thoại",
      variantLabel: "Đen 256GB",
      imageUrl: "",
      imageEmoji: "📱",
      expectedProductVersion: 3,
    },
  ],
  subtotal: 18990000,
  shippingFee: 0,
  totalAmount: 18990000,
  currency: "VND",
  payUrl: "https://test-payment.momo.vn/pay/ord-pending-1",
  createdAt: "2026-11-05T10:00:00Z",
  updatedAt: "2026-11-05T10:00:00Z",
}

function renderOrders() {
  return render(
    <MemoryRouter initialEntries={["/don-hang"]}>
      <Routes>
        <Route path="/don-hang" element={<OrdersPage />} />
      </Routes>
    </MemoryRouter>
  )
}

describe("OrdersPage", () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it("renders order history, links each item to product snapshot, and reloads counts after cancel", async () => {
    const user = userEvent.setup()
    vi.mocked(api.listOrders)
      .mockResolvedValueOnce({
        items: [PENDING_ORDER],
        page: 1,
        pageSize: 10,
        totalItems: 1,
        totalPages: 1,
        statusCounts: { PENDING_PAYMENT: 1, CANCELLED: 0 },
      })
      .mockResolvedValueOnce({
        items: [{ ...PENDING_ORDER, status: "CANCELLED", cancelReason: "USER_CANCELLED" }],
        page: 1,
        pageSize: 10,
        totalItems: 1,
        totalPages: 1,
        statusCounts: { PENDING_PAYMENT: 0, CANCELLED: 1 },
      })
    vi.mocked(api.cancelOrder).mockResolvedValue({
      ...PENDING_ORDER,
      status: "CANCELLED",
      cancelReason: "USER_CANCELLED",
    })

    renderOrders()

    expect(await screen.findByText("ORD-20261105-PND001")).toBeInTheDocument()
    const itemLink = screen.getByRole("link", { name: /Nova X15/i })
    expect(itemLink).toHaveAttribute("href", "/don-hang/ord-pending-1/san-pham/item-pending-1")

    await user.click(screen.getByRole("button", { name: /Hủy đơn/i }))
    await waitFor(() => {
      expect(api.cancelOrder).toHaveBeenCalledWith("ord-pending-1")
    })
    await waitFor(() => {
      expect(api.listOrders).toHaveBeenCalledTimes(2)
    })
    expect(within(screen.getByTestId("orders-tab-CANCELLED")).getByText("1")).toBeInTheDocument()
  })

  it("displays status count badges including All tab and filters by status", async () => {
    const user = userEvent.setup()
    vi.mocked(api.listOrders).mockResolvedValue({
      items: [{ ...PENDING_ORDER, status: "DELIVERED", paymentMethod: "COD", paymentStatus: "PAID", payUrl: undefined }],
      page: 1,
      pageSize: 10,
      totalItems: 7,
      totalPages: 1,
      statusCounts: {
        PENDING_PAYMENT: 1,
        PENDING_CONFIRMATION: 0,
        CONFIRMED: 2,
        PREPARING: 0,
        SHIPPING: 0,
        DELIVERED: 3,
        DELIVERY_FAILED: 0,
        CANCELLED: 1,
      },
    })

    renderOrders()

    const article = await screen.findByRole("article")
    expect(within(article).getByText("Đã giao")).toBeInTheDocument()
    expect(within(article).queryByRole("button", { name: /Hủy đơn/i })).not.toBeInTheDocument()

    expect(within(screen.getByTestId("orders-tab-ALL")).getByText("7")).toBeInTheDocument()
    expect(within(screen.getByTestId("orders-tab-PENDING_PAYMENT")).getByText("1")).toBeInTheDocument()
    expect(within(screen.getByTestId("orders-tab-CONFIRMED")).getByText("2")).toBeInTheDocument()
    expect(within(screen.getByTestId("orders-tab-DELIVERED")).getByText("3")).toBeInTheDocument()
    expect(within(screen.getByTestId("orders-tab-SHIPPING")).getByText("0")).toBeInTheDocument()

    await user.click(screen.getByTestId("orders-tab-PENDING_CONFIRMATION"))
    await waitFor(() =>
      expect(api.listOrders).toHaveBeenLastCalledWith(
        { page: 1, pageSize: 10, status: "PENDING_CONFIRMATION", q: undefined },
        expect.anything()
      )
    )
  })

  it("searches orders by product name and supports clearing search", async () => {
    const user = userEvent.setup()
    vi.mocked(api.listOrders).mockResolvedValue({
      items: [PENDING_ORDER],
      page: 1,
      pageSize: 10,
      totalItems: 1,
      totalPages: 1,
      statusCounts: { PENDING_PAYMENT: 1 },
    })

    renderOrders()
    await screen.findByText("ORD-20261105-PND001")

    const searchInput = screen.getByTestId("orders-search-input")
    await user.type(searchInput, "Nova X15")
    await user.keyboard("{Enter}")

    await waitFor(() =>
      expect(api.listOrders).toHaveBeenLastCalledWith(
        { page: 1, pageSize: 10, status: undefined, q: "Nova X15" },
        expect.anything()
      )
    )

    await user.click(screen.getByTestId("orders-search-clear"))
    await waitFor(() =>
      expect(api.listOrders).toHaveBeenLastCalledWith(
        { page: 1, pageSize: 10, status: undefined, q: undefined },
        expect.anything()
      )
    )
  })

  it("renders contextual empty state when search has no results", async () => {
    const user = userEvent.setup()
    vi.mocked(api.listOrders)
      .mockResolvedValueOnce({
        items: [PENDING_ORDER],
        page: 1,
        pageSize: 10,
        totalItems: 1,
        totalPages: 1,
        statusCounts: { PENDING_PAYMENT: 1 },
      })
      .mockResolvedValueOnce({
        items: [],
        page: 1,
        pageSize: 10,
        totalItems: 0,
        totalPages: 0,
        statusCounts: { PENDING_PAYMENT: 0 },
      })

    renderOrders()
    await screen.findByText("ORD-20261105-PND001")

    await user.type(screen.getByTestId("orders-search-input"), "KhongTonTai{Enter}")
    expect(await screen.findByText(/Không tìm thấy đơn hàng khớp với/i)).toBeInTheDocument()
    expect(screen.getByRole("button", { name: /Xóa tìm kiếm/i })).toBeInTheDocument()
  })
})
