import { useContext } from "react"
import { CategoriesContext } from "@/context/categories-context"

export function useCategories() {
  return useContext(CategoriesContext)
}
