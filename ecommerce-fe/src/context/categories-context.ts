import { createContext } from "react"
import type { StorefrontCategory } from "@/lib/types"

export interface CategoriesContextValue {
  categories: StorefrontCategory[]
  loading: boolean
  error: string | null
  reload: () => void
}

export const CategoriesContext = createContext<CategoriesContextValue>({
  categories: [],
  loading: false,
  error: null,
  reload: () => {},
})
