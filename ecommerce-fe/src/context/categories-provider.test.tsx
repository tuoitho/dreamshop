import { render, screen } from "@testing-library/react"
import { beforeEach, describe, expect, it, vi } from "vitest"
import { listStorefrontCategories } from "@/lib/api"
import { useCategories } from "@/hooks/use-categories"
import { CategoriesProvider } from "./categories-provider"

vi.mock("@/lib/api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/api")>()
  return {
    ...actual,
    listStorefrontCategories: vi.fn(),
  }
})

function Consumer() {
  const { categories, loading } = useCategories()
  if (loading) return <p>loading</p>
  return (
    <ul>
      {categories.map((cat) => (
        <li key={cat.id}>
          {cat.emoji} {cat.name}
        </li>
      ))}
    </ul>
  )
}

describe("CategoriesProvider", () => {
  beforeEach(() => {
    vi.mocked(listStorefrontCategories).mockReset()
  })

  it("loads storefront categories from API and provides them to consumers", async () => {
    vi.mocked(listStorefrontCategories).mockResolvedValueOnce([
      {
        id: "dien-thoai",
        name: "Smartphone",
        emoji: "📱",
        description: "Flagship",
        sortOrder: 10,
        activeProductCount: 4,
      },
      {
        id: "phu-kien",
        name: "Phụ kiện",
        emoji: "🔌",
        description: "Cáp sạc",
        sortOrder: 20,
        activeProductCount: 1,
      },
    ])

    render(
      <CategoriesProvider>
        <Consumer />
      </CategoriesProvider>
    )

    expect(await screen.findByText("📱 Smartphone")).toBeInTheDocument()
    expect(screen.getByText("🔌 Phụ kiện")).toBeInTheDocument()
  })
})
