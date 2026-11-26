import * as fs from "node:fs"
import * as path from "node:path"
import { fileURLToPath } from "node:url"
import { expect, test } from "@playwright/test"
import {
  loadContractSnapshots,
  mountContractRoutes,
  type ContractRoute,
} from "../../../fixtures/contract-routes"

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const SNAPSHOTS_DIR = path.resolve(__dirname, "../../../../contracts/http-snapshots")
const IMGS_DIR = path.resolve(__dirname, "../../../reports/admin-categories/imgs")

const snapshots = loadContractSnapshots(
  [
    path.join(SNAPSHOTS_DIR, "identity-auth.json"),
    path.join(SNAPSHOTS_DIR, "bff-admin.json"),
  ],
  {
    nullable: ["phone", "dateOfBirth", "gender", "provinceCode", "wardCode", "addressLine"],
  }
)

interface CategoryItem {
  id: string
  name: string
  emoji: string
  description: string
  sortOrder: number
  isActive: boolean
  activeProductCount: number
  totalProductCount: number
  createdAt: string
  updatedAt: string
}

test.describe("Mode 2 (Shape-Locked Mock): Admin Category Management", () => {
  test.beforeAll(() => {
    fs.mkdirSync(IMGS_DIR, { recursive: true })
  })

  test("tạo, sửa, chặn xóa danh mục đang có sản phẩm, xóa danh mục trống và giữ state sau reload", async ({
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
    permsBody.data = [
      "category.view",
      "category.create",
      "category.update",
      "category.delete",
      "product.view",
    ]

    const baseList = structuredClone(
      snapshots.snapshots.admin_categories_list_200.responseBody as {
        data: {
          items: CategoryItem[]
          activeCount: number
          hiddenCount: number
        }
        message: string
      }
    )

    const items: CategoryItem[] = structuredClone(baseList.data.items)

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
        path: "/api/v1/admin/categories",
        auth: "bearer",
        handle: () => {
          const sorted = [...items].sort((a, b) =>
            a.sortOrder !== b.sortOrder ? a.sortOrder - b.sortOrder : a.id.localeCompare(b.id)
          )
          const activeCount = sorted.filter((c) => c.isActive).length
          const hiddenCount = sorted.length - activeCount
          return {
            snapshot: "admin_categories_list_200",
            body: {
              data: { items: sorted, activeCount, hiddenCount },
              message: "Admin categories retrieved.",
            },
          }
        },
      },
      {
        method: "POST",
        path: "/api/v1/admin/categories",
        auth: "bearer",
        requestSnapshot: "admin_category_create_201",
        handle: ({ body }) => {
          const payload = (body ?? {}) as Partial<CategoryItem>
          const created: CategoryItem = {
            id: payload.id || "thiet-bi-am-thanh",
            name: payload.name || "Thiết bị âm thanh",
            emoji: payload.emoji || "🔊",
            description: payload.description || "",
            sortOrder: payload.sortOrder ?? 25,
            isActive: payload.isActive ?? true,
            activeProductCount: 0,
            totalProductCount: 0,
            createdAt: "2026-11-27T04:00:00Z",
            updatedAt: "2026-11-27T04:00:00Z",
          }
          items.push(created)
          return {
            snapshot: "admin_category_create_201",
            body: { data: created, message: "Category created." },
          }
        },
      },
      {
        method: "PUT",
        path: /^\/api\/v1\/admin\/categories\/[^/]+$/,
        auth: "bearer",
        requestSnapshot: "admin_category_update_200",
        handle: ({ url, body }) => {
          const id = decodeURIComponent(url.pathname.split("/").pop() ?? "")
          const payload = (body ?? {}) as Partial<CategoryItem>
          const idx = items.findIndex((c) => c.id === id)
          if (idx >= 0) {
            items[idx] = {
              ...items[idx],
              name: payload.name ?? items[idx].name,
              emoji: payload.emoji ?? items[idx].emoji,
              description: payload.description ?? items[idx].description,
              sortOrder: payload.sortOrder ?? items[idx].sortOrder,
              isActive: payload.isActive ?? items[idx].isActive,
              updatedAt: "2026-11-27T04:05:00Z",
            }
          }
          return {
            snapshot: "admin_category_update_200",
            body: { data: items[idx >= 0 ? idx : 0], message: "Category updated." },
          }
        },
      },
      {
        method: "DELETE",
        path: /^\/api\/v1\/admin\/categories\/[^/]+$/,
        auth: "bearer",
        handle: ({ url }) => {
          const id = decodeURIComponent(url.pathname.split("/").pop() ?? "")
          const target = items.find((c) => c.id === id)
          if (target && target.totalProductCount > 0) {
            return { snapshot: "admin_category_delete_in_use_409" }
          }
          const idx = items.findIndex((c) => c.id === id)
          if (idx >= 0) items.splice(idx, 1)
          return {
            snapshot: "admin_category_delete_200",
            body: { data: { id }, message: "Category deleted." },
          }
        },
      },
    ]

    await mountContractRoutes(page, snapshots, routes)
    await page.context().addCookies([
      {
        name: "admin_refresh_token",
        value: "e2e-admin-refresh-cookie",
        domain: "localhost",
        path: "/api/v1/auth/admin",
        httpOnly: true,
        sameSite: "Lax",
      },
    ])

    await page.goto("/categories")
    await expect(page.getByTestId("category-row-dien-thoai")).toBeVisible()
    await expect(page.getByTestId("category-row-phu-kien")).toBeVisible()

    // Create new category
    await page.getByRole("button", { name: "Thêm danh mục" }).click()
    await page.getByLabel("Tên danh mục *").fill("Thiết bị âm thanh")
    await page.getByLabel("Mã slug (URL)").fill("thiet-bi-am-thanh")
    await page.getByLabel("Biểu tượng (Emoji)").fill("🔊")
    await page.getByLabel("Thứ tự hiển thị *").fill("25")
    await page.getByLabel("Mô tả ngắn").fill("Loa Bluetooth, soundbar")
    const createResp = page.waitForResponse(
      (resp) => resp.url().endsWith("/api/v1/admin/categories") && resp.status() === 201
    )
    await page.getByRole("button", { name: "Lưu danh mục" }).click()
    await createResp
    await expect(page.getByTestId("category-row-thiet-bi-am-thanh")).toBeVisible()

    // Rename dien-thoai
    await page.getByRole("button", { name: "Chỉnh sửa danh mục Điện thoại" }).click()
    await page.getByLabel("Tên danh mục *").fill("Smartphone Chính Hãng")
    const updateResp = page.waitForResponse(
      (resp) =>
        resp.url().endsWith("/api/v1/admin/categories/dien-thoai") && resp.status() === 200
    )
    await page.getByRole("button", { name: "Lưu danh mục" }).click()
    await updateResp
    await expect(page.getByTestId("category-row-dien-thoai")).toContainText("Smartphone Chính Hãng")

    // Delete in-use category -> 409 CATEGORY_IN_USE
    await page.getByRole("button", { name: "Xóa danh mục Smartphone Chính Hãng" }).click()
    const inUseResp = page.waitForResponse(
      (resp) =>
        resp.url().endsWith("/api/v1/admin/categories/dien-thoai") && resp.status() === 409
    )
    await page.getByRole("button", { name: "Xác nhận xóa" }).click()
    await inUseResp
    await expect(page.getByRole("alert")).toContainText("2 sản phẩm")
    await page.getByRole("button", { name: "Hủy" }).click()

    // Delete unused category -> 200
    await page.getByRole("button", { name: "Xóa danh mục Phụ kiện" }).click()
    const deleteOkResp = page.waitForResponse(
      (resp) =>
        resp.url().endsWith("/api/v1/admin/categories/phu-kien") && resp.status() === 200
    )
    await page.getByRole("button", { name: "Xác nhận xóa" }).click()
    await deleteOkResp
    await expect(page.getByTestId("category-row-phu-kien")).toBeHidden()

    // Reload verifies stateful persistence via HttpOnly cookie refresh
    await page.reload()
    await expect(page.getByTestId("category-row-dien-thoai")).toContainText("Smartphone Chính Hãng")
    await expect(page.getByTestId("category-row-thiet-bi-am-thanh")).toBeVisible()
    await expect(page.getByTestId("category-row-phu-kien")).toBeHidden()

    await page.screenshot({
      path: path.join(IMGS_DIR, "01-admin-categories-desktop.png"),
      fullPage: false,
    })
  })
})
