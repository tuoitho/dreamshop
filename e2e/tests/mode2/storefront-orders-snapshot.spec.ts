import * as fs from "node:fs"
import * as path from "node:path"
import { fileURLToPath } from "node:url"
import { expect, test } from "@playwright/test"
import {
  loadContractSnapshots,
  mountContractRoutes,
  type ContractRoute,
} from "../../fixtures/contract-routes"
import { assertNoTokenInWebStorage } from "../../fixtures/kong-auth"

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const SNAPSHOTS_DIR = path.resolve(__dirname, "../../../contracts/http-snapshots")
const IMGS_DIR = path.resolve(__dirname, "../../reports/order-history-snapshot/imgs")

const snapshots = loadContractSnapshots(
  [
    path.join(SNAPSHOTS_DIR, "identity-auth.json"),
    path.join(SNAPSHOTS_DIR, "bff-storefront.json"),
    path.join(SNAPSHOTS_DIR, "bff-orders.json"),
    path.join(SNAPSHOTS_DIR, "bff-notifications.json"),
  ],
  {
    nullable: ["phone", "dateOfBirth", "gender", "provinceCode", "wardCode", "addressLine"],
  }
)

interface OrderItemShape {
  itemId?: string
  cartItemId?: string
  productId: string
  skuId: string
  quantity: number
  unitPrice: number
  lineTotal: number
  expectedName: string
  brand: string
  categoryName: string
  variantLabel: string
  imageUrl: string
  imageEmoji: string
  expectedProductVersion: number
  productSnapshot?: {
    shortDescription?: string
    description?: string
    details: string[]
    images: string[]
    videos?: string[]
    originalPrice?: number
  }
}

interface OrderShape {
  orderId: string
  orderCode: string
  userId: string
  status: string
  paymentMethod: string
  paymentStatus: string
  items: OrderItemShape[]
  [key: string]: unknown
}

test.describe("Mode 2 (Shape-Locked Mock): Order History Search, Tab Counts & Product Snapshot", () => {
  test.beforeAll(() => {
    fs.mkdirSync(IMGS_DIR, { recursive: true })
  })

  test("hiển thị count theo tab, tìm kiếm theo tên sản phẩm, xem bản chụp đầy đủ và điều hướng Xem trực tiếp", async ({
    page,
  }) => {
    const baseList = structuredClone(
      snapshots.snapshots.orders_list_200.responseBody as {
        data: {
          items: OrderShape[]
          page: number
          pageSize: number
          totalItems: number
          totalPages: number
          statusCounts: Record<string, number>
        }
        message: string
      }
    )

    const baseDetail = structuredClone(
      snapshots.snapshots.orders_detail_200.responseBody as {
        data: OrderShape
        message: string
      }
    )

    const deliveredOrder: OrderShape = structuredClone(baseList.data.items[0])
    deliveredOrder.orderId = "ord-123"
    deliveredOrder.orderCode = "ORD-20261105-ABC123"
    deliveredOrder.status = "DELIVERED"
    deliveredOrder.paymentStatus = "PAID"
    deliveredOrder.items[0].itemId = "item-1"
    deliveredOrder.items[0].expectedName = "Nova X15"
    deliveredOrder.items[0].variantLabel = "Đen 256GB"

    const cancelledOrder: OrderShape = structuredClone(baseList.data.items[0])
    cancelledOrder.orderId = "ord-456"
    cancelledOrder.orderCode = "ORD-20261104-XYZ456"
    cancelledOrder.status = "CANCELLED"
    cancelledOrder.paymentStatus = "REFUNDED"
    cancelledOrder.items[0].itemId = "item-2"
    cancelledOrder.items[0].productId = "audio-1"
    cancelledOrder.items[0].skuId = "audio-1-v1"
    cancelledOrder.items[0].expectedName = "AirPods Pro 2"
    cancelledOrder.items[0].brand = "Apple"
    cancelledOrder.items[0].categoryName = "Âm thanh"
    cancelledOrder.items[0].variantLabel = "Trắng USB-C"

    const allOrders: OrderShape[] = [deliveredOrder, cancelledOrder]

    const detailBody = structuredClone(baseDetail)
    detailBody.data.orderId = "ord-123"
    detailBody.data.orderCode = "ORD-20261105-ABC123"
    detailBody.data.status = "DELIVERED"
    detailBody.data.paymentStatus = "PAID"

    await page.routeWebSocket("**/api/v1/ws/notifications*", (ws) => {
      ws.send(JSON.stringify({ event: "connected", unreadCount: 0 }))
    })

    const routes: ContractRoute[] = [
      {
        method: "POST",
        path: "/api/v1/auth/refresh",
        auth: "refreshCookie",
        handle: () => ({ snapshot: "auth_refresh_200" }),
      },
      {
        method: "GET",
        path: "/api/v1/users/me",
        auth: "bearer",
        handle: () => ({ snapshot: "users_me_200" }),
      },
      {
        method: "GET",
        path: "/api/v1/storefront/products",
        handle: () => ({ snapshot: "storefront_products_200" }),
      },
      {
        method: "GET",
        path: /^\/api\/v1\/storefront\/products\/[^/]+$/,
        handle: () => ({ snapshot: "storefront_product_detail_200" }),
      },
      {
        method: "GET",
        path: /^\/api\/v1\/storefront\/products\/[^/]+\/reviews$/,
        handle: () => ({ snapshot: "storefront_product_reviews_200" }),
      },
      {
        method: "GET",
        path: "/api/v1/reviews/eligibility",
        auth: "bearer",
        unauthenticatedSnapshot: "bff_unauthenticated_401",
        handle: () => ({ snapshot: "reviews_eligibility_200" }),
      },
      {
        method: "GET",
        path: "/api/v1/storefront/categories",
        handle: () => ({ snapshot: "storefront_categories_200" }),
      },
      {
        method: "GET",
        path: "/api/v1/cart",
        auth: "bearer",
        unauthenticatedSnapshot: "bff_unauthenticated_401",
        handle: () => ({ snapshot: "cart_get_200" }),
      },
      {
        method: "GET",
        path: "/api/v1/favorites",
        auth: "bearer",
        unauthenticatedSnapshot: "bff_unauthenticated_401",
        handle: () => ({ snapshot: "favorites_get_200" }),
      },
      {
        method: "GET",
        path: "/api/v1/notifications",
        auth: "bearer",
        unauthenticatedSnapshot: "notifications_unauthorized_401",
        handle: () => ({ snapshot: "notifications_list_200" }),
      },
      {
        method: "POST",
        path: "/api/v1/notifications/ws-ticket",
        auth: "bearer",
        unauthenticatedSnapshot: "notifications_unauthorized_401",
        handle: () => ({ snapshot: "notifications_ws_ticket_200" }),
      },
      {
        method: "GET",
        path: "/api/v1/orders",
        auth: "bearer",
        unauthenticatedSnapshot: "bff_unauthenticated_401",
        handle: ({ url }) => {
          const statusFilter = (url.searchParams.get("status") ?? "").trim()
          const q = (url.searchParams.get("q") ?? "").trim().toLowerCase()

          const matchingQuery = allOrders.filter((order) => {
            if (!q) return true
            if (order.orderCode.toLowerCase().includes(q)) return true
            return order.items.some(
              (item) =>
                item.expectedName.toLowerCase().includes(q) ||
                item.variantLabel.toLowerCase().includes(q) ||
                item.brand.toLowerCase().includes(q) ||
                item.skuId.toLowerCase().includes(q)
            )
          })

          const counts: Record<string, number> = {
            PENDING_PAYMENT: 0,
            PENDING_CONFIRMATION: 0,
            CONFIRMED: 0,
            PREPARING: 0,
            SHIPPING: 0,
            DELIVERED: 0,
            DELIVERY_FAILED: 0,
            CANCELLED: 0,
          }
          for (const order of matchingQuery) {
            counts[order.status] = (counts[order.status] ?? 0) + 1
          }

          const filtered = statusFilter
            ? matchingQuery.filter((order) => order.status === statusFilter)
            : matchingQuery

          const body = structuredClone(baseList)
          body.data.items = structuredClone(filtered)
          body.data.totalItems = filtered.length
          body.data.totalPages = filtered.length > 0 ? 1 : 0
          body.data.statusCounts = counts
          return { snapshot: "orders_list_200", body }
        },
      },
      {
        method: "GET",
        path: /^\/api\/v1\/orders\/[^/]+$/,
        auth: "bearer",
        unauthenticatedSnapshot: "bff_unauthenticated_401",
        handle: ({ url }) => {
          const orderId = url.pathname.split("/").pop() ?? ""
          if (orderId !== "ord-123") {
            return { snapshot: "orders_detail_not_found_404" }
          }
          return { snapshot: "orders_detail_200", body: structuredClone(detailBody) }
        },
      },
    ]

    await mountContractRoutes(page, snapshots, routes)
    await page.context().addCookies([
      {
        name: "refresh_token",
        value: "e2e-customer-orders-session",
        domain: "localhost",
        path: "/api/v1/auth",
        httpOnly: true,
        sameSite: "Lax",
      },
    ])

    await page.goto("/don-hang")
    await expect(page.getByRole("heading", { name: "Đơn mua của tôi" })).toBeVisible()
    await expect(page.getByText("ORD-20261105-ABC123")).toBeVisible()
    await expect(page.getByText("ORD-20261104-XYZ456")).toBeVisible()
    await expect(page.getByTestId("orders-tab-ALL")).toContainText("2")
    await expect(page.getByTestId("orders-tab-DELIVERED")).toContainText("1")
    await expect(page.getByTestId("orders-tab-CANCELLED")).toContainText("1")
    await assertNoTokenInWebStorage(page)

    await page.screenshot({
      path: path.join(IMGS_DIR, "01-orders-initial-desktop.png"),
      fullPage: true,
    })

    const searchInput = page.getByTestId("orders-search-input")
    await searchInput.fill("Nova X15")
    await searchInput.press("Enter")

    await expect(page.getByText("ORD-20261105-ABC123")).toBeVisible()
    await expect(page.getByText("ORD-20261104-XYZ456")).toBeHidden()
    await expect(page.getByTestId("orders-tab-ALL")).toContainText("1")
    await expect(page.getByTestId("orders-tab-CANCELLED")).toContainText("0")

    await page.screenshot({
      path: path.join(IMGS_DIR, "02-orders-search-desktop.png"),
      fullPage: true,
    })

    await page.getByRole("link", { name: /Nova X15/i }).first().click()
    await expect(page).toHaveURL(/\/don-hang\/ord-123\/san-pham\/item-1$/)
    await expect(page.getByTestId("snapshot-banner")).toBeVisible()
    await expect(page.getByText("Bản chụp sản phẩm tại thời điểm đặt hàng")).toBeVisible()
    await expect(page.getByText("Flagship 5G màn hình AMOLED 120Hz")).toBeVisible()
    await expect(page.getByText("Màn hình 6.7 inch AMOLED 120Hz")).toBeVisible()

    await page.screenshot({
      path: path.join(IMGS_DIR, "03-product-snapshot-desktop.png"),
      fullPage: true,
    })

    // Reload proves HttpOnly cookie session restore + direct URL persistence.
    await page.reload()
    await expect(page.getByTestId("snapshot-banner")).toBeVisible()
    await expect(page.getByRole("heading", { name: "Nova X15" })).toBeVisible()
    await assertNoTokenInWebStorage(page)

    await page.getByTestId("snapshot-live-link").click()
    await expect(page).toHaveURL(/\/san-pham\/dt-1$/)
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible()

    await page.screenshot({
      path: path.join(IMGS_DIR, "04-live-product-redirect-desktop.png"),
      fullPage: true,
    })
  })
})
