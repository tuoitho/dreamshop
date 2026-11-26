import { describe, expect, it } from "vitest"
import { ADMIN_CONSOLE_PERMISSIONS, hasAnyAdminPermission } from "./permissions"

describe("ADMIN_CONSOLE_PERMISSIONS", () => {
  it("grants admin console access to category-only operators", () => {
    expect(ADMIN_CONSOLE_PERMISSIONS).toContain("category.view")
    expect(ADMIN_CONSOLE_PERMISSIONS).toContain("category.create")
    expect(ADMIN_CONSOLE_PERMISSIONS).toContain("category.update")
    expect(ADMIN_CONSOLE_PERMISSIONS).toContain("category.delete")

    expect(hasAnyAdminPermission(["category.view"])).toBe(true)
    expect(hasAnyAdminPermission(["category.update"])).toBe(true)
    expect(hasAnyAdminPermission(["cart.view", "order.create"])).toBe(false)
  })
})
