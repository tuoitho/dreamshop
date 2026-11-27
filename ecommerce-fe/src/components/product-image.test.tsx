import { render, screen } from "@testing-library/react"
import { describe, expect, it } from "vitest"
import { ProductImage } from "./product-image"

describe("ProductImage", () => {
  it("renders a neutral muted image placeholder with accessible label", () => {
    const { container } = render(<ProductImage label="Nova X" className="rounded-lg" />)

    const placeholder = screen.getByRole("img", { name: "Nova X" })
    expect(placeholder).toHaveClass("bg-muted", "rounded-lg")
    expect(container.querySelector("svg")).not.toBeNull()
    expect(container.innerHTML).not.toContain("hsl(")
  })
})
