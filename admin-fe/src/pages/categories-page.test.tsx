import { render, screen, waitFor, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { MemoryRouter } from "react-router-dom"
import { afterEach, describe, expect, it, vi } from "vitest"
import { AuthContext, type AuthContextValue } from "@/context/auth-context"
import * as api from "@/lib/api"
import type { AdminCategoriesPage } from "@/lib/types"
import { CategoriesPage } from "./categories-page"

function makeAuth(permissions: string[]): AuthContextValue {
  const permSet = new Set(permissions)
  return {
    status: "authenticated",
    user: {
      userId: "u-1",
      email: "admin@example.com",
      fullName: "Admin DreamShop",
      roles: ["ADMIN"],
    },
    permissions: permSet,
    hasAnyAdminAccess: true,
    can: (perm: string) => permSet.has(perm),
    login: vi.fn(),
    logout: vi.fn(),
    refreshPermissions: vi.fn(),
  }
}

const sampleCategoriesPage: AdminCategoriesPage = {
  items: [
    {
      id: "dien-thoai",
      name: "Điện thoại",
      emoji: "📱",
      description: "Smartphone chính hãng",
      sortOrder: 10,
      isActive: true,
      activeProductCount: 2,
      totalProductCount: 2,
      createdAt: "2026-11-26T05:00:00Z",
      updatedAt: "2026-11-26T05:00:00Z",
    },
    {
      id: "phu-kien",
      name: "Phụ kiện",
      emoji: "🔌",
      description: "Cáp sạc, củ sạc nhanh",
      sortOrder: 90,
      isActive: false,
      activeProductCount: 0,
      totalProductCount: 0,
      createdAt: "2026-11-26T05:10:00Z",
      updatedAt: "2026-11-26T05:10:00Z",
    },
  ],
  activeCount: 1,
  hiddenCount: 1,
}

describe("CategoriesPage", () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it("renders categories, filters by status, creates a category, toggles visibility, and surfaces CATEGORY_IN_USE on delete", async () => {
    const listSpy = vi.spyOn(api, "listAdminCategories").mockResolvedValue(sampleCategoriesPage)
    const createSpy = vi.spyOn(api, "createAdminCategory").mockResolvedValue({
      id: "thiet-bi-am-thanh",
      name: "Thiết bị âm thanh",
      emoji: "🔊",
      description: "Loa Bluetooth",
      sortOrder: 100,
      isActive: true,
      activeProductCount: 0,
      totalProductCount: 0,
      createdAt: "2026-11-27T04:00:00Z",
      updatedAt: "2026-11-27T04:00:00Z",
    })
    const updateSpy = vi.spyOn(api, "updateAdminCategory").mockResolvedValue({
      ...sampleCategoriesPage.items[0]!,
      isActive: false,
    })
    const deleteSpy = vi
      .spyOn(api, "deleteAdminCategory")
      .mockRejectedValueOnce(
        new api.ApiClientError(409, "Category in use", "CATEGORY_IN_USE", "trace-1", {
          productCount: "2",
        })
      )
      .mockResolvedValueOnce({ id: "phu-kien" })

    render(
      <MemoryRouter>
        <AuthContext.Provider
          value={makeAuth([
            "category.view",
            "category.create",
            "category.update",
            "category.delete",
          ])}
        >
          <CategoriesPage />
        </AuthContext.Provider>
      </MemoryRouter>
    )

    expect(await screen.findByText("Điện thoại")).toBeInTheDocument()
    expect(screen.getByText("Phụ kiện")).toBeInTheDocument()

    // Filter by hidden
    await userEvent.click(screen.getByRole("button", { name: /^đang ẩn/i }))
    await waitFor(() =>
      expect(listSpy).toHaveBeenCalledWith(
        expect.objectContaining({ status: "hidden" }),
        expect.anything()
      )
    )

    // Create category inside centered Dialog modal
    await userEvent.click(screen.getByRole("button", { name: /thêm danh mục/i }))
    expect(screen.getByRole("dialog")).toHaveAttribute("data-slot", "dialog-content")
    await userEvent.type(await screen.findByLabelText(/tên danh mục/i), "Thiết bị âm thanh")
    await userEvent.type(screen.getByLabelText(/mô tả ngắn/i), "Loa Bluetooth")
    await userEvent.click(screen.getByRole("button", { name: /lưu danh mục/i }))

    await waitFor(() => expect(createSpy).toHaveBeenCalledTimes(1))
    expect(createSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        name: "Thiết bị âm thanh",
        description: "Loa Bluetooth",
        isActive: true,
      })
    )

    // Toggle visibility on dien-thoai
    await userEvent.click(screen.getByRole("button", { name: /ẩn danh mục điện thoại/i }))
    await waitFor(() =>
      expect(updateSpy).toHaveBeenCalledWith(
        "dien-thoai",
        expect.objectContaining({ isActive: false })
      )
    )

    // Attempt delete on in-use category -> surfaces product count error
    await userEvent.click(screen.getByRole("button", { name: /xóa danh mục điện thoại/i }))
    const dialog = await screen.findByRole("dialog")
    await userEvent.click(within(dialog).getByRole("button", { name: /xác nhận xóa/i }))
    expect(await screen.findByRole("alert")).toHaveTextContent(/2 sản phẩm/i)
    await userEvent.click(within(dialog).getByRole("button", { name: /^hủy$/i }))

    // Delete unused category succeeds
    await userEvent.click(screen.getByRole("button", { name: /xóa danh mục phụ kiện/i }))
    const dialog2 = await screen.findByRole("dialog")
    await userEvent.click(within(dialog2).getByRole("button", { name: /xác nhận xóa/i }))
    await waitFor(() => expect(deleteSpy).toHaveBeenLastCalledWith("phu-kien"))
  })

  it("hides mutation controls when operator only holds category.view", async () => {
    vi.spyOn(api, "listAdminCategories").mockResolvedValue(sampleCategoriesPage)

    render(
      <MemoryRouter>
        <AuthContext.Provider value={makeAuth(["category.view"])}>
          <CategoriesPage />
        </AuthContext.Provider>
      </MemoryRouter>
    )

    expect(await screen.findByText("Điện thoại")).toBeInTheDocument()
    expect(screen.queryByRole("button", { name: /thêm danh mục/i })).not.toBeInTheDocument()
    expect(screen.queryByRole("button", { name: /chỉnh sửa danh mục/i })).not.toBeInTheDocument()
    expect(screen.queryByRole("button", { name: /xóa danh mục/i })).not.toBeInTheDocument()
  })
})
