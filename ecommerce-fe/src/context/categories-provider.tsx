import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react"
import { listStorefrontCategories, toErrorInfo } from "@/lib/api"
import type { StorefrontCategory } from "@/lib/types"
import { CategoriesContext } from "./categories-context"

export function CategoriesProvider({ children }: { children: ReactNode }) {
  const [categories, setCategories] = useState<StorefrontCategory[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [reloadKey, setReloadKey] = useState(0)

  useEffect(() => {
    const controller = new AbortController()
    let active = true
    setLoading(true)
    setError(null)

    listStorefrontCategories(controller.signal)
      .then((items) => {
        if (active) {
          setCategories(items)
          setLoading(false)
        }
      })
      .catch((err) => {
        if (active) {
          setError(toErrorInfo(err).message)
          setLoading(false)
        }
      })

    return () => {
      active = false
      controller.abort()
    }
  }, [reloadKey])

  const reload = useCallback(() => {
    setReloadKey((k) => k + 1)
  }, [])

  const value = useMemo(
    () => ({
      categories,
      loading,
      error,
      reload,
    }),
    [categories, loading, error, reload]
  )

  return <CategoriesContext value={value}>{children}</CategoriesContext>
}
