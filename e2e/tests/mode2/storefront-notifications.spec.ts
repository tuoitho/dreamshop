import * as fs from "node:fs"
import * as path from "node:path"
import { fileURLToPath } from "node:url"
import { expect, test, type WebSocketRoute } from "@playwright/test"
import {
  loadContractSnapshots,
  mountContractRoutes,
  type ContractRoute,
} from "../../fixtures/contract-routes"
import { assertNoTokenInWebStorage } from "../../fixtures/kong-auth"

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const SNAPSHOTS_DIR = path.resolve(__dirname, "../../../contracts/http-snapshots")
const IMGS_DIR = path.resolve(__dirname, "../../reports/notifications/imgs")

const snapshots = loadContractSnapshots(
  [
    path.join(SNAPSHOTS_DIR, "identity-auth.json"),
    path.join(SNAPSHOTS_DIR, "bff-storefront.json"),
    path.join(SNAPSHOTS_DIR, "bff-notifications.json"),
  ],
  {
    nullable: ["phone", "dateOfBirth", "gender", "provinceCode", "wardCode", "addressLine"],
  }
)

test.describe("Mode 2 (Shape-Locked Mock): Storefront Notification Bell & WebSocket", () => {
  test.beforeAll(() => {
    fs.mkdirSync(IMGS_DIR, { recursive: true })
  })

  test("tải thông báo, nhận đẩy WebSocket realtime, đánh dấu tất cả đã đọc và giữ state sau reload", async ({
    page,
  }) => {
    const baseList = structuredClone(
      snapshots.snapshots.notifications_list_200.responseBody as {
        data: {
          items: Array<Record<string, unknown>>
          page: number
          pageSize: number
          totalItems: number
          totalPages: number
          unreadCount: number
        }
        message: string
      }
    )

    const liveItem = {
      id: "33333333-3333-4333-8333-333333333333",
      audience: "CUSTOMER",
      eventType: "OrderShipping",
      severity: "INFO",
      title: "Đơn hàng #ORD-20261127-002 đang được giao",
      body: "Đơn hàng ORD-20261127-002 đã được bàn giao cho GHN - Mã vận đơn: GHN8899.",
      actionUrl: "/don-hang/ord-2",
      referenceType: "ORDER",
      referenceId: "ord-2",
      read: false,
      createdAt: "2026-11-27T05:15:00Z",
    }

    const state = {
      items: structuredClone(baseList.data.items),
      unreadCount: baseList.data.unreadCount,
    }

    let activeWs: WebSocketRoute | null = null
    let wsTicketSeen = ""
    await page.routeWebSocket("**/api/v1/ws/notifications*", (ws) => {
      activeWs = ws
      const url = new URL(ws.url())
      wsTicketSeen = url.searchParams.get("ticket") ?? ""
      ws.send(JSON.stringify({ event: "connected", unreadCount: state.unreadCount }))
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
        handle: ({ url }) => {
          const unreadOnly = url.searchParams.get("unreadOnly") === "true"
          const filtered = unreadOnly ? state.items.filter((i) => !i.read) : state.items
          const body = structuredClone(baseList)
          body.data.items = structuredClone(filtered)
          body.data.totalItems = filtered.length
          body.data.totalPages = filtered.length > 0 ? 1 : 0
          body.data.unreadCount = state.unreadCount
          return { snapshot: "notifications_list_200", body }
        },
      },
      {
        method: "POST",
        path: "/api/v1/notifications/ws-ticket",
        auth: "bearer",
        unauthenticatedSnapshot: "notifications_unauthorized_401",
        handle: () => ({ snapshot: "notifications_ws_ticket_200" }),
      },
      {
        method: "POST",
        path: "/api/v1/notifications/read-all",
        auth: "bearer",
        unauthenticatedSnapshot: "notifications_unauthorized_401",
        handle: () => {
          const updated = state.unreadCount
          state.items = state.items.map((item) => ({
            ...item,
            read: true,
            readAt: "2026-11-27T05:20:00Z",
          }))
          state.unreadCount = 0
          const resp = structuredClone(
            snapshots.snapshots.notifications_read_all_200.responseBody as {
              data: { updatedCount: number; unreadCount: number }
              message: string
            }
          )
          resp.data.updatedCount = updated
          resp.data.unreadCount = 0
          return { snapshot: "notifications_read_all_200", body: resp }
        },
      },
    ]

    await mountContractRoutes(page, snapshots, routes)
    await page.context().addCookies([
      {
        name: "refresh_token",
        value: "e2e-customer-notif-session",
        domain: "localhost",
        path: "/api/v1/auth",
        httpOnly: true,
        sameSite: "Lax",
      },
    ])

    await page.goto("/")
    await expect(page.getByTestId("notification-unread-badge")).toHaveText("1")
    await expect.poll(() => wsTicketSeen).toBe("ws-ticket-demo-001")
    await assertNoTokenInWebStorage(page)

    // Push live notification over WebSocket
    state.items = [liveItem, ...state.items]
    state.unreadCount = 2
    activeWs!.send(
      JSON.stringify({
        event: "notification",
        unreadCount: 2,
        notification: liveItem,
      })
    )

    await expect(page.getByTestId("notification-unread-badge")).toHaveText("2")
    await page.getByTestId("notification-bell-trigger").click()
    await expect(page.getByTestId("notification-popover")).toBeVisible()
    await expect(page.getByTestId("notification-live-indicator")).toBeVisible()
    await expect(page.getByText("Đơn hàng #ORD-20261127-002 đang được giao").first()).toBeVisible()
    await expect(page.getByText("Giao thành công #ORD-20261127-001 — Đánh giá ngay!")).toBeVisible()

    await page.screenshot({
      path: path.join(IMGS_DIR, "01-storefront-bell-live-push-desktop.png"),
      fullPage: false,
    })

    // Mark all read and verify persistence across reload
    await page.getByTestId("notification-mark-all-read").click()
    await expect(page.getByTestId("notification-unread-badge")).toHaveCount(0)

    await page.reload()
    await expect(page.getByTestId("notification-bell-trigger")).toBeVisible()
    await expect(page.getByTestId("notification-unread-badge")).toHaveCount(0)
    await page.getByTestId("notification-bell-trigger").click()
    await expect(page.getByTestId("notification-popover")).toBeVisible()

    await page.screenshot({
      path: path.join(IMGS_DIR, "02-storefront-bell-after-read-reload-desktop.png"),
      fullPage: false,
    })

    // Navigate to full notifications page via "Xem tất cả thông báo"
    await page.getByTestId("notification-view-all").click()
    await expect(page).toHaveURL(/\/thong-bao$/)
    await expect(page.getByRole("heading", { name: "Thông báo của tôi" })).toBeVisible()
    await expect(page.getByText("Đơn hàng #ORD-20261127-002 đang được giao")).toBeVisible()
    await page.getByTestId("notifications-filter-unread").click()
    await expect(page.getByText("Bạn đã đọc hết mọi thông báo")).toBeVisible()
    await page.getByTestId("notifications-filter-all").click()

    await page.screenshot({
      path: path.join(IMGS_DIR, "05-storefront-notifications-page-desktop.png"),
      fullPage: true,
    })
  })
})
