import { beforeEach, describe, expect, it, vi } from "vitest"
import { fireEvent, render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { MemoryRouter, Route, Routes } from "react-router-dom"
import * as api from "@/lib/api"
import type { OrderDetail } from "@/lib/types"
import OrderProductSnapshotPage from "./order-product-snapshot-page"

vi.mock("@/lib/api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/api")>()
  return {
    ...actual,
    getOrder: vi.fn(),
  }
})

const RICH_ORDER: OrderDetail = {
  orderId: "ord-snap-1",
  orderCode: "ORD-20261202-SNP001",
  userId: "u-1",
  status: "DELIVERED",
  paymentMethod: "MOMO",
  paymentStatus: "PAID",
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
      itemId: "item-1",
      productId: "dt-1",
      skuId: "dt-1-v1",
      quantity: 2,
      unitPrice: 18990000,
      lineTotal: 37980000,
      expectedName: "Nova X15 Pro",
      brand: "Nova",
      categoryName: "Điện thoại",
      variantLabel: "Đen 256GB",
      imageUrl: "https://cdn.example/dt-1-main.png",
      imageEmoji: "📱",
      expectedProductVersion: 4,
      productSnapshot: {
        shortDescription: "Flagship 5G màn hình AMOLED 120Hz siêu mượt",
        description: "Thiết kế khung titan bền bỉ.\nPin 5000mAh sạc nhanh 67W.",
        details: ["Màn hình 6.7 inch AMOLED 120Hz", "RAM 12GB / ROM 256GB"],
        images: ["https://cdn.example/dt-1-main.png", "https://cdn.example/dt-1-back.png"],
        videos: ["https://cdn.example/dt-1-demo.mp4"],
        originalPrice: 21990000,
      },
    },
  ],
  subtotal: 37980000,
  shippingFee: 0,
  totalAmount: 37980000,
  currency: "VND",
  createdAt: "2026-12-02T03:00:00Z",
  updatedAt: "2026-12-02T03:00:00Z",
}

function renderSnapshot(path = "/don-hang/ord-snap-1/san-pham/item-1") {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/don-hang/:orderId/san-pham/:itemId" element={<OrderProductSnapshotPage />} />
      </Routes>
    </MemoryRouter>
  )
}

describe("OrderProductSnapshotPage", () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it("renders full product snapshot with gallery switching, discount, specs, banner, and live link", async () => {
    const user = userEvent.setup()
    vi.mocked(api.getOrder).mockResolvedValue(RICH_ORDER)

    renderSnapshot()

    expect(await screen.findByTestId("snapshot-banner")).toBeInTheDocument()
    expect(screen.getByText(/Bản chụp sản phẩm tại thời điểm đặt hàng/i)).toBeInTheDocument()
    expect(screen.getAllByText("ORD-20261202-SNP001").length).toBeGreaterThanOrEqual(1)
    expect(screen.getByRole("heading", { name: "Nova X15 Pro" })).toBeInTheDocument()
    expect(screen.getByText("Flagship 5G màn hình AMOLED 120Hz siêu mượt")).toBeInTheDocument()
    expect(screen.getByText(/Thiết kế khung titan bền bỉ/i)).toBeInTheDocument()
    expect(screen.getByText("Màn hình 6.7 inch AMOLED 120Hz")).toBeInTheDocument()
    expect(screen.getByText("RAM 12GB / ROM 256GB")).toBeInTheDocument()
    expect(screen.getByText("-14%")).toBeInTheDocument()

    const liveLinks = screen.getAllByRole("link", { name: /Xem trực tiếp/i })
    expect(liveLinks.length).toBeGreaterThanOrEqual(1)
    for (const link of liveLinks) {
      expect(link).toHaveAttribute("href", "/san-pham/dt-1")
    }

    const thumbButtons = screen.getAllByRole("button", { name: /Xem ảnh/i })
    expect(thumbButtons).toHaveLength(2)
    await user.click(thumbButtons[1])
    const mainImg = screen.getByTestId("snapshot-gallery-main")
    expect(mainImg).toHaveAttribute("src", "https://cdn.example/dt-1-back.png")
  })

  it("renders legacy fallback notice when productSnapshot is missing", async () => {
    vi.mocked(api.getOrder).mockResolvedValue({
      ...RICH_ORDER,
      items: [{ ...RICH_ORDER.items[0], productSnapshot: undefined }],
    })

    renderSnapshot()

    expect(await screen.findByTestId("snapshot-legacy-notice")).toBeInTheDocument()
    expect(screen.getByRole("heading", { name: "Nova X15 Pro" })).toBeInTheDocument()
    expect(screen.getAllByRole("link", { name: /Xem trực tiếp/i })[0]).toHaveAttribute("href", "/san-pham/dt-1")
  })

  it("shows not-found state when itemId does not match any item in the order", async () => {
    vi.mocked(api.getOrder).mockResolvedValue(RICH_ORDER)

    renderSnapshot("/don-hang/ord-snap-1/san-pham/unknown-item")

    expect(await screen.findByText(/Không tìm thấy sản phẩm trong đơn hàng này/i)).toBeInTheDocument()
    expect(screen.getByRole("link", { name: /Quay lại đơn hàng/i })).toHaveAttribute("href", "/don-hang/ord-snap-1")
  })

  it("handles broken image and video media gracefully without crashing", async () => {
    vi.mocked(api.getOrder).mockResolvedValue(RICH_ORDER)

    renderSnapshot()

    const mainImg = await screen.findByTestId("snapshot-gallery-main")
    fireEvent.error(mainImg)
    expect(screen.queryByTestId("snapshot-gallery-main")).not.toBeInTheDocument()

    const videoEl = screen.getByTestId("snapshot-video-0")
    fireEvent.error(videoEl)
    expect(screen.getByText(/Video bản chụp không còn khả dụng/i)).toBeInTheDocument()
  })
})
