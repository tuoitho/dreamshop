import * as fs from "node:fs"
import * as path from "node:path"
import { fileURLToPath } from "node:url"
import { expect, test, type WebSocketRoute } from "@playwright/test"
import {
  loadContractSnapshots,
  mountContractRoutes,
  type ContractRoute,
} from "../../../fixtures/contract-routes"

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const SNAPSHOTS_DIR = path.resolve(__dirname, "../../../../contracts/http-snapshots")
const IMGS_DIR = path.resolve(__dirname, "../../../reports/notifications/imgs")

const snapshots = loadContractSnapshots(
  [
    path.join(SNAPSHOTS_DIR, "identity-auth.json"),
    path.join(SNAPSHOTS_DIR, "bff-admin.json"),
    path.join(SNAPSHOTS_DIR, "bff-notifications.json"),
  ],
  {
    nullable: ["phone", "dateOfBirth", "gender", "provinceCode", "wardCode", "addressLine"],
  }
)

test.describe("Mode 2 (Shape-Locked Mock): Admin Operational Alerts & WebSocket", () => {
  test.beforeAll(() => {
    fs.mkdirSync(IMGS_DIR, { recursive: true })
  })

  test("hiển thị chuông cảnh báo CRITICAL/WARNING theo quyền notification.admin.view, nhận WebSocket live và đánh dấu đã đọc", async ({
    page,
  }) => {
    const adminProfile = structuredClone(
      snapshots.snapshots.users_me_200.responseBody as Record<string, unknown>
    )
    adminProfile.email = "admin@example.com"
    adminProfile.fullName = "Quản trị viên Hệ thống"
    adminProfile.roles = ["ADMIN"]

    const permsBody = structuredClone(
      snapshots.snapshots.users_me_permissions_200.responseBody as Record<string, unknown>
    )
    permsBody.data = ["order.admin.view", "notification.admin.view"]

    const baseList = structuredClone(
      snapshots.snapshots.admin_notifications_list_200.responseBody as {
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

    const initialAlertId = String(baseList.data.items[0]!.id)
    const liveWarningAlert = {
      id: "44444444-4444-4444-8444-444444444444",
      audience: "ADMIN",
      eventType: "OrderDeliveryFailed",
      severity: "WARNING",
      title: "Giao hàng thất bại #ORD-20261127-010",
      body: "Đơn hàng ORD-20261127-010 giao không thành công. Lý do: Không liên hệ được người nhận.",
      actionUrl: "/orders?orderId=ord-10",
      referenceType: "ORDER",
      referenceId: "ord-10",
      read: false,
      createdAt: "2026-11-27T05:18:00Z",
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
        path: "/api/v1/auth/admin/refresh",
        auth: "refreshCookie",
        handle: () => ({ snapshot: "auth_refresh_200" }),
      },
      {
        method: "GET",
        path: "/api/v1/users/me",
        auth: "bearer",
        handle: () => ({ snapshot: "users_me_200", body: adminProfile }),
      },
      {
        method: "GET",
        path: "/api/v1/users/me/permissions",
        auth: "bearer",
        handle: () => ({ snapshot: "users_me_permissions_200", body: permsBody }),
      },
      {
        method: "GET",
        path: "/api/v1/admin/orders",
        auth: "bearer",
        handle: () => ({ snapshot: "admin_orders_list_200" }),
      },
      {
        method: "GET",
        path: "/api/v1/admin/orders/ord-9",
        auth: "bearer",
        handle: () => ({ snapshot: "admin_order_detail_200" }),
      },
      {
        method: "GET",
        path: "/api/v1/admin/notifications",
        auth: "bearer",
        unauthenticatedSnapshot: "notifications_unauthorized_401",
        handle: ({ url }) => {
          const unreadOnly = url.searchParams.get("unreadOnly") === "true"
          const severity = (url.searchParams.get("severity") ?? "").toUpperCase()
          let filtered = state.items
          if (unreadOnly) filtered = filtered.filter((i) => !i.read)
          if (severity) filtered = filtered.filter((i) => String(i.severity).toUpperCase() === severity)
          const body = structuredClone(baseList)
          body.data.items = structuredClone(filtered)
          body.data.totalItems = filtered.length
          body.data.totalPages = filtered.length > 0 ? 1 : 0
          body.data.unreadCount = state.unreadCount
          return { snapshot: "admin_notifications_list_200", body }
        },
      },
      {
        method: "POST",
        path: "/api/v1/admin/notifications/ws-ticket",
        auth: "bearer",
        unauthenticatedSnapshot: "notifications_unauthorized_401",
        handle: () => ({ snapshot: "admin_notifications_ws_ticket_200" }),
      },
      {
        method: "PATCH",
        path: `/api/v1/admin/notifications/${initialAlertId}/read`,
        auth: "bearer",
        unauthenticatedSnapshot: "notifications_unauthorized_401",
        handle: () => {
          state.items = state.items.map((item) =>
            item.id === initialAlertId
              ? { ...item, read: true, readAt: "2026-11-27T05:22:00Z" }
              : item
          )
          state.unreadCount = state.items.filter((i) => !i.read).length
          const resp = structuredClone(
            snapshots.snapshots.admin_notifications_mark_read_200.responseBody as {
              data: { notification: Record<string, unknown>; unreadCount: number }
              message: string
            }
          )
          resp.data.unreadCount = state.unreadCount
          return { snapshot: "admin_notifications_mark_read_200", body: resp }
        },
      },
    ]

    await mountContractRoutes(page, snapshots, routes)
    await page.context().addCookies([
      {
        name: "admin_refresh_token",
        value: "e2e-admin-notif-session",
        domain: "localhost",
        path: "/api/v1/auth/admin",
        httpOnly: true,
        sameSite: "Lax",
      },
    ])

    await page.goto("http://localhost:5174/orders")
    await expect(page.getByTestId("admin-notification-unread-badge")).toHaveText("1")
    await expect.poll(() => wsTicketSeen).toBe("ws-ticket-demo-001")

    // Live WARNING alert pushed over WebSocket
    state.items = [liveWarningAlert, ...state.items]
    state.unreadCount = 2
    activeWs!.send(
      JSON.stringify({
        event: "notification",
        unreadCount: 2,
        notification: liveWarningAlert,
      })
    )

    await expect(page.getByTestId("admin-notification-unread-badge")).toHaveText("2")
    await page.getByTestId("admin-notification-bell-trigger").click()
    await expect(page.getByTestId("admin-notification-popover")).toBeVisible()
    await expect(page.getByTestId("admin-notification-live-indicator")).toBeVisible()
    await expect(page.getByText("CẦN XỬ LÝ: Hoàn tiền MoMo thất bại #ORD-20261127-009")).toBeVisible()
    await expect(page.getByText("Giao hàng thất bại #ORD-20261127-010").first()).toBeVisible()

    await page.screenshot({
      path: path.join(IMGS_DIR, "03-admin-bell-live-alert-desktop.png"),
      fullPage: false,
    })

    // Click CRITICAL alert to mark it read
    await page.getByTestId(`admin-notification-item-${initialAlertId}`).click()
    await expect(page.getByTestId("admin-notification-unread-badge")).toHaveText("1")

    await page.reload()
    await expect(page.getByTestId("admin-notification-unread-badge")).toHaveText("1")

    await page.screenshot({
      path: path.join(IMGS_DIR, "04-admin-bell-after-ack-desktop.png"),
      fullPage: false,
    })

    // Close the deep-linked OrderDetailSheet first, then navigate to full admin notifications page
    await page.keyboard.press("Escape")
    await expect(page.getByRole("dialog")).toHaveCount(0)
    await page.getByTestId("admin-notification-bell-trigger").click()
    await page.getByTestId("admin-notification-view-all").click()
    await expect(page).toHaveURL(/\/notifications$/)
    await expect(page.getByRole("heading", { name: "Trung tâm thông báo & Cảnh báo" })).toBeVisible()
    await page.getByTestId("admin-notifications-severity-CRITICAL").click()
    await expect(page.getByText("CẦN XỬ LÝ: Hoàn tiền MoMo thất bại #ORD-20261127-009")).toBeVisible()
    await expect(page.getByText("Giao hàng thất bại #ORD-20261127-010")).toHaveCount(0)
    await page.getByTestId("admin-notifications-severity-ALL").click()

    await page.screenshot({
      path: path.join(IMGS_DIR, "06-admin-notifications-page-desktop.png"),
      fullPage: true,
    })
  })
})
