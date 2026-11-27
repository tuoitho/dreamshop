import { zodResolver } from "@hookform/resolvers/zod"
import {
  AlertCircle,
  Eye,
  EyeOff,
  Loader2,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  Trash2,
} from "lucide-react"
import { useCallback, useEffect, useState, type FormEvent } from "react"
import { useForm } from "react-hook-form"
import { z } from "zod"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent } from "@/components/ui/card"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Skeleton } from "@/components/ui/skeleton"
import { Switch } from "@/components/ui/switch"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"
import { Textarea } from "@/components/ui/textarea"
import { useAuth } from "@/hooks/use-auth"
import {
  createAdminCategory,
  deleteAdminCategory,
  listAdminCategories,
  updateAdminCategory,
} from "@/lib/api"
import { resolveErrorMessage } from "@/lib/error-messages"
import { formatDateTime, formatNumber } from "@/lib/format"
import type { AdminCategoriesPage, AdminCategory } from "@/lib/types"
import { cn } from "@/lib/utils"

type CategoryStatusFilter = "all" | "active" | "hidden"

const EMOJI_SUGGESTIONS = ["📱", "💻", "🎧", "⌚", "👕", "🏠", "💄", "📚", "🎮", "📷", "🔊", "📦"]

const categoryFormSchema = z.object({
  id: z
    .string()
    .trim()
    .refine(
      (val) => val === "" || /^[a-z0-9][a-z0-9-]{1,63}$/.test(val),
      "Mã slug chỉ gồm chữ thường không dấu, số và dấu gạch ngang (2–64 ký tự)."
    ),
  name: z
    .string()
    .trim()
    .min(1, "Vui lòng nhập tên danh mục.")
    .max(100, "Tên danh mục tối đa 100 ký tự."),
  emoji: z.string().trim().max(16, "Biểu tượng tối đa 16 ký tự."),
  description: z.string().trim().max(300, "Mô tả tối đa 300 ký tự."),
  sortOrder: z.coerce
    .number()
    .int("Thứ tự hiển thị phải là số nguyên.")
    .min(0, "Thứ tự hiển thị không được âm.")
    .max(999999, "Thứ tự hiển thị tối đa 999999."),
  isActive: z.boolean(),
})

type CategoryFormInput = z.input<typeof categoryFormSchema>
type CategoryFormValues = z.output<typeof categoryFormSchema>

export function CategoriesPage() {
  const { can } = useAuth()
  const canCreate = can("category.create")
  const canUpdate = can("category.update")
  const canDelete = can("category.delete")

  const [statusFilter, setStatusFilter] = useState<CategoryStatusFilter>("all")
  const [searchDraft, setSearchDraft] = useState("")
  const [appliedQuery, setAppliedQuery] = useState("")
  const [data, setData] = useState<AdminCategoriesPage | null>(null)
  const [loading, setLoading] = useState(true)
  const [errorMessage, setErrorMessage] = useState<string | null>(null)

  const [drawerOpen, setDrawerOpen] = useState(false)
  const [editingCategory, setEditingCategory] = useState<AdminCategory | null>(null)
  const [formError, setFormError] = useState<string | null>(null)

  const [togglingId, setTogglingId] = useState<string | null>(null)
  const [deletingTarget, setDeletingTarget] = useState<AdminCategory | null>(null)
  const [deletingBusy, setDeletingBusy] = useState(false)
  const [deleteError, setDeleteError] = useState<string | null>(null)

  const {
    register,
    handleSubmit,
    reset,
    watch,
    setValue,
    formState: { errors, isSubmitting },
  } = useForm<CategoryFormInput, unknown, CategoryFormValues>({
    resolver: zodResolver(categoryFormSchema),
    defaultValues: {
      id: "",
      name: "",
      emoji: "📦",
      description: "",
      sortOrder: 100,
      isActive: true,
    },
  })

  const watchedIsActive = watch("isActive")
  const watchedEmoji = watch("emoji")

  const loadCategories = useCallback(
    async (signal?: AbortSignal) => {
      setLoading(true)
      setErrorMessage(null)
      try {
        const res = await listAdminCategories(
          {
            status: statusFilter,
            q: appliedQuery || undefined,
          },
          signal
        )
        if (signal?.aborted) return
        setData(res)
      } catch (error) {
        if (!signal?.aborted) {
          setErrorMessage(resolveErrorMessage(error))
        }
      } finally {
        if (!signal?.aborted) {
          setLoading(false)
        }
      }
    },
    [statusFilter, appliedQuery]
  )

  useEffect(() => {
    const controller = new AbortController()
    void loadCategories(controller.signal)
    return () => controller.abort()
  }, [loadCategories])

  const handleSearchSubmit = (event: FormEvent) => {
    event.preventDefault()
    setAppliedQuery(searchDraft.trim())
  }

  const openCreateDrawer = () => {
    const nextSort =
      data && data.items.length > 0
        ? Math.max(...data.items.map((item) => item.sortOrder)) + 10
        : 10
    setEditingCategory(null)
    setFormError(null)
    reset({
      id: "",
      name: "",
      emoji: "📦",
      description: "",
      sortOrder: nextSort,
      isActive: true,
    })
    setDrawerOpen(true)
  }

  const openEditDrawer = (category: AdminCategory) => {
    setEditingCategory(category)
    setFormError(null)
    reset({
      id: category.id,
      name: category.name,
      emoji: category.emoji || "📦",
      description: category.description || "",
      sortOrder: category.sortOrder,
      isActive: category.isActive,
    })
    setDrawerOpen(true)
  }

  const onSubmit = async (values: CategoryFormValues) => {
    setFormError(null)
    try {
      if (editingCategory) {
        await updateAdminCategory(editingCategory.id, {
          name: values.name,
          emoji: values.emoji || "📦",
          description: values.description,
          sortOrder: values.sortOrder,
          isActive: values.isActive,
        })
      } else {
        await createAdminCategory({
          ...(values.id ? { id: values.id } : {}),
          name: values.name,
          emoji: values.emoji || "📦",
          description: values.description,
          sortOrder: values.sortOrder,
          isActive: values.isActive,
        })
      }
      setDrawerOpen(false)
      await loadCategories()
    } catch (error) {
      setFormError(resolveErrorMessage(error))
    }
  }

  const handleToggleVisibility = async (category: AdminCategory) => {
    setTogglingId(category.id)
    setErrorMessage(null)
    try {
      await updateAdminCategory(category.id, {
        name: category.name,
        emoji: category.emoji || "📦",
        description: category.description || "",
        sortOrder: category.sortOrder,
        isActive: !category.isActive,
      })
      await loadCategories()
    } catch (error) {
      setErrorMessage(resolveErrorMessage(error))
    } finally {
      setTogglingId(null)
    }
  }

  const handleConfirmDelete = async () => {
    if (!deletingTarget) return
    setDeletingBusy(true)
    setDeleteError(null)
    try {
      await deleteAdminCategory(deletingTarget.id)
      setDeletingTarget(null)
      await loadCategories()
    } catch (error) {
      setDeleteError(resolveErrorMessage(error))
    } finally {
      setDeletingBusy(false)
    }
  }

  const totalCount = (data?.activeCount ?? 0) + (data?.hiddenCount ?? 0)
  const items = data?.items ?? []

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-foreground">
            Quản lý danh mục sản phẩm
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Định nghĩa danh mục tập trung, thứ tự hiển thị và trạng thái ẩn/hiện đồng bộ trực tiếp
            lên Storefront và bộ lọc kho.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => void loadCategories()}
            disabled={loading}
          >
            <RefreshCw className={loading ? "size-3.5 animate-spin" : "size-3.5"} />
            Làm mới
          </Button>
          {canCreate && (
            <Button type="button" size="sm" onClick={openCreateDrawer}>
              <Plus className="size-4" />
              Thêm danh mục
            </Button>
          )}
        </div>
      </div>

      {errorMessage && (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-900"
        >
          <AlertCircle className="mt-0.5 size-4 shrink-0 text-red-600" />
          <span>{errorMessage}</span>
        </div>
      )}

      <div className="grid gap-4 sm:grid-cols-3">
        <div className="rounded-xl border border-border bg-card px-5 py-4">
          <div className="text-xs font-medium text-muted-foreground">Tổng danh mục</div>
          <div className="mt-1 font-mono text-2xl font-semibold text-foreground tabular-nums">
            {formatNumber(totalCount)}
          </div>
        </div>
        <div className="rounded-xl border border-border bg-card px-5 py-4">
          <div className="text-xs font-medium text-muted-foreground">Đang hiển thị (Storefront)</div>
          <div className="mt-1 font-mono text-2xl font-semibold text-emerald-700 tabular-nums">
            {formatNumber(data?.activeCount ?? 0)}
          </div>
        </div>
        <div className="rounded-xl border border-border bg-card px-5 py-4">
          <div className="text-xs font-medium text-muted-foreground">Đang ẩn</div>
          <div className="mt-1 font-mono text-2xl font-semibold text-amber-800 tabular-nums">
            {formatNumber(data?.hiddenCount ?? 0)}
          </div>
        </div>
      </div>

      <Card className="overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-5 py-4">
          <div className="inline-flex flex-wrap items-center gap-1 rounded-lg border border-border bg-muted p-1">
            {(
              [
                { key: "all", label: "Tất cả", count: totalCount },
                { key: "active", label: "Đang hiển thị", count: data?.activeCount ?? 0 },
                { key: "hidden", label: "Đang ẩn", count: data?.hiddenCount ?? 0 },
              ] as const
            ).map((tab) => (
              <button
                key={tab.key}
                type="button"
                onClick={() => setStatusFilter(tab.key)}
                className={cn(
                  "inline-flex cursor-pointer items-center gap-2 rounded-md px-3 py-1.5 text-xs font-medium transition-colors",
                  statusFilter === tab.key
                    ? "border border-border bg-card font-semibold text-foreground shadow-2xs"
                    : "text-muted-foreground hover:text-foreground"
                )}
              >
                <span>{tab.label}</span>
                <span className="rounded-full bg-background px-1.5 py-0.5 font-mono text-[11px] tabular-nums">
                  {formatNumber(tab.count)}
                </span>
              </button>
            ))}
          </div>

          <form onSubmit={handleSearchSubmit} className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground" />
              <Input
                value={searchDraft}
                onChange={(e) => setSearchDraft(e.target.value)}
                placeholder="Tìm theo tên, slug hoặc mô tả…"
                className="w-56 pl-8 text-xs sm:w-64"
              />
            </div>
            <Button type="submit" variant="outline" size="sm">
              Lọc
            </Button>
          </form>
        </div>

        <CardContent className="p-0">
          {loading && !data ? (
            <div className="space-y-3 p-6">
              <Skeleton className="h-10 w-full" />
              <Skeleton className="h-10 w-full" />
              <Skeleton className="h-10 w-full" />
            </div>
          ) : items.length > 0 ? (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Danh mục</TableHead>
                  <TableHead className="w-24 text-right">Thứ tự</TableHead>
                  <TableHead className="w-36 text-right">Sản phẩm</TableHead>
                  <TableHead className="w-32">Trạng thái</TableHead>
                  <TableHead className="w-40">Cập nhật</TableHead>
                  {(canUpdate || canDelete) && (
                    <TableHead className="w-56 text-right">Thao tác</TableHead>
                  )}
                </TableRow>
              </TableHeader>
              <TableBody>
                {items.map((cat) => (
                  <TableRow key={cat.id} data-testid={`category-row-${cat.id}`}>
                    <TableCell>
                      <div className="flex items-start gap-3">
                        <span
                          aria-hidden="true"
                          className="flex size-10 shrink-0 items-center justify-center rounded-lg border border-border bg-muted/60 text-lg"
                        >
                          {cat.emoji || "📦"}
                        </span>
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-semibold text-foreground">{cat.name}</span>
                            <span className="rounded bg-muted px-1.5 py-0.5 font-mono text-[11px] text-muted-foreground">
                              {cat.id}
                            </span>
                          </div>
                          <p className="mt-0.5 line-clamp-1 text-xs text-muted-foreground">
                            {cat.description || "Chưa có mô tả"}
                          </p>
                        </div>
                      </div>
                    </TableCell>
                    <TableCell className="text-right font-mono text-xs font-medium tabular-nums">
                      {formatNumber(cat.sortOrder)}
                    </TableCell>
                    <TableCell className="text-right font-mono text-xs tabular-nums">
                      <div className="font-semibold text-foreground">
                        {formatNumber(cat.activeProductCount)} đang bán
                      </div>
                      {cat.totalProductCount !== cat.activeProductCount && (
                        <div className="text-[11px] text-muted-foreground">
                          {formatNumber(cat.totalProductCount)} tổng
                        </div>
                      )}
                    </TableCell>
                    <TableCell>
                      {cat.isActive ? (
                        <Badge variant="success">Hiển thị</Badge>
                      ) : (
                        <Badge variant="secondary">Đang ẩn</Badge>
                      )}
                    </TableCell>
                    <TableCell className="font-mono text-xs text-muted-foreground">
                      {formatDateTime(cat.updatedAt)}
                    </TableCell>
                    {(canUpdate || canDelete) && (
                      <TableCell className="text-right">
                        <div className="flex items-center justify-end gap-1.5">
                          {canUpdate && (
                            <>
                              <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                aria-label={
                                  cat.isActive
                                    ? `Ẩn danh mục ${cat.name}`
                                    : `Hiện danh mục ${cat.name}`
                                }
                                disabled={togglingId === cat.id}
                                onClick={() => void handleToggleVisibility(cat)}
                              >
                                {cat.isActive ? (
                                  <>
                                    <EyeOff className="size-3.5" />
                                    Ẩn
                                  </>
                                ) : (
                                  <>
                                    <Eye className="size-3.5" />
                                    Hiện
                                  </>
                                )}
                              </Button>
                              <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                aria-label={`Chỉnh sửa danh mục ${cat.name}`}
                                onClick={() => openEditDrawer(cat)}
                              >
                                <Pencil className="size-3.5" />
                                Sửa
                              </Button>
                            </>
                          )}
                          {canDelete && (
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              aria-label={`Xóa danh mục ${cat.name}`}
                              className="text-red-700 hover:bg-red-50"
                              onClick={() => {
                                setDeleteError(null)
                                setDeletingTarget(cat)
                              }}
                            >
                              <Trash2 className="size-3.5" />
                              Xóa
                            </Button>
                          )}
                        </div>
                      </TableCell>
                    )}
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          ) : (
            <div className="px-6 py-12 text-center text-sm text-muted-foreground">
              Không tìm thấy danh mục phù hợp với bộ lọc hiện tại.
            </div>
          )}
        </CardContent>
      </Card>

      <Dialog open={drawerOpen} onOpenChange={setDrawerOpen}>
        <DialogContent className="flex max-h-[90vh] w-[calc(100vw-2rem)] max-w-xl flex-col gap-0 overflow-hidden p-0">
          <DialogHeader className="border-b border-border px-6 py-4 pr-12">
            <DialogTitle>
              {editingCategory ? "Chỉnh sửa danh mục" : "Thêm danh mục mới"}
            </DialogTitle>
            <DialogDescription>
              {editingCategory
                ? `Cập nhật tên, mô tả, thứ tự và trạng thái hiển thị cho mã ${editingCategory.id}. Thay đổi tên sẽ đồng bộ ngay sang mọi sản phẩm thuộc danh mục này.`
                : "Tạo danh mục sản phẩm mới để hiển thị trên trang chủ, thanh điều hướng và bộ lọc Storefront."}
            </DialogDescription>
          </DialogHeader>

          <form
            onSubmit={handleSubmit(onSubmit)}
            className="flex min-h-0 flex-1 flex-col"
            noValidate
          >
            <div className="flex-1 space-y-5 overflow-y-auto px-6 py-5">
              {formError && (
                <div
                  role="alert"
                  className="flex items-start gap-2.5 rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-medium text-red-900"
                >
                  <AlertCircle className="mt-0.5 size-4 shrink-0 text-red-600" />
                  <span>{formError}</span>
                </div>
              )}

              <div className="space-y-1.5">
                <Label htmlFor="cat-name">Tên danh mục *</Label>
                <Input
                  id="cat-name"
                  placeholder="Ví dụ: Phụ kiện công nghệ"
                  aria-invalid={Boolean(errors.name)}
                  {...register("name")}
                />
                {errors.name && (
                  <p className="text-xs font-medium text-red-700">{errors.name.message}</p>
                )}
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="cat-id">Mã slug (URL)</Label>
                <Input
                  id="cat-id"
                  placeholder="Tự sinh từ tên danh mục nếu để trống"
                  disabled={Boolean(editingCategory)}
                  className="font-mono text-xs"
                  aria-invalid={Boolean(errors.id)}
                  {...register("id")}
                />
                <p className="text-[11px] text-muted-foreground">
                  {editingCategory
                    ? "Mã slug cố định để giữ nguyên liên kết URL và khóa ngoại sản phẩm."
                    : "Dùng cho tham số ?danh-muc=<slug> trên Storefront (ví dụ: phu-kien-cong-nghe)."}
                </p>
                {errors.id && (
                  <p className="text-xs font-medium text-red-700">{errors.id.message}</p>
                )}
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="cat-emoji">Biểu tượng (Emoji)</Label>
                  <Input
                    id="cat-emoji"
                    placeholder="📦"
                    aria-invalid={Boolean(errors.emoji)}
                    {...register("emoji")}
                  />
                  {errors.emoji && (
                    <p className="text-xs font-medium text-red-700">{errors.emoji.message}</p>
                  )}
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="cat-sort">Thứ tự hiển thị *</Label>
                  <Input
                    id="cat-sort"
                    type="number"
                    min={0}
                    max={999999}
                    aria-invalid={Boolean(errors.sortOrder)}
                    {...register("sortOrder")}
                  />
                  <p className="text-[11px] text-muted-foreground">Số nhỏ hiển thị trước.</p>
                  {errors.sortOrder && (
                    <p className="text-xs font-medium text-red-700">{errors.sortOrder.message}</p>
                  )}
                </div>
              </div>

              <div className="space-y-1.5">
                <span className="text-xs font-medium text-muted-foreground">Chọn nhanh biểu tượng</span>
                <div className="flex flex-wrap gap-1.5">
                  {EMOJI_SUGGESTIONS.map((emoji) => (
                    <button
                      key={emoji}
                      type="button"
                      onClick={() => setValue("emoji", emoji)}
                      className={cn(
                        "flex size-8 cursor-pointer items-center justify-center rounded-lg border text-base transition-colors",
                        watchedEmoji === emoji
                          ? "border-primary bg-primary/10"
                          : "border-border bg-card hover:bg-muted"
                      )}
                    >
                      {emoji}
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="cat-desc">Mô tả ngắn</Label>
                <Textarea
                  id="cat-desc"
                  rows={3}
                  placeholder="Mô tả ngắn hiển thị ở thẻ danh mục nổi bật trên trang chủ…"
                  aria-invalid={Boolean(errors.description)}
                  {...register("description")}
                />
                {errors.description && (
                  <p className="text-xs font-medium text-red-700">{errors.description.message}</p>
                )}
              </div>

              <div className="rounded-lg border border-border bg-background px-4 py-3">
                <label className="flex cursor-pointer items-center justify-between gap-3">
                  <div>
                    <div className="text-sm font-medium text-foreground">
                      Hiển thị trên Storefront
                    </div>
                    <p className="text-xs text-muted-foreground">
                      Khi tắt, danh mục và sản phẩm thuộc danh mục này sẽ tạm ẩn khỏi cửa hàng.
                    </p>
                  </div>
                  <Switch
                    checked={watchedIsActive}
                    onCheckedChange={(checked) => setValue("isActive", checked)}
                    aria-label="Hiển thị trên Storefront"
                  />
                </label>
              </div>
            </div>

            <DialogFooter className="border-t border-border bg-muted/20 px-6 py-4">
              <Button
                type="button"
                variant="outline"
                onClick={() => setDrawerOpen(false)}
                disabled={isSubmitting}
              >
                Hủy
              </Button>
              <Button type="submit" disabled={isSubmitting}>
                {isSubmitting && <Loader2 className="size-4 animate-spin" />}
                Lưu danh mục
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog
        open={Boolean(deletingTarget)}
        onOpenChange={(open) => {
          if (!open) {
            setDeletingTarget(null)
            setDeleteError(null)
          }
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Xác nhận xóa danh mục</DialogTitle>
            <DialogDescription>
              Bạn có chắc chắn muốn xóa danh mục{" "}
              <span className="font-semibold text-foreground">{deletingTarget?.name}</span> (
              <span className="font-mono">{deletingTarget?.id}</span>)? Thao tác này không thể
              hoàn tác.
            </DialogDescription>
          </DialogHeader>

          {deletingTarget && deletingTarget.totalProductCount > 0 && !deleteError && (
            <div className="rounded-lg border border-amber-300 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-950">
              Danh mục này hiện đang có{" "}
              <span className="font-semibold">{formatNumber(deletingTarget.totalProductCount)}</span>{" "}
              sản phẩm tham chiếu. Hệ thống sẽ từ chối xóa cho đến khi các sản phẩm được chuyển sang
              danh mục khác — bạn có thể dùng nút <strong>Ẩn</strong> thay thế.
            </div>
          )}

          {deleteError && (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-medium text-red-900"
            >
              <AlertCircle className="mt-0.5 size-4 shrink-0 text-red-600" />
              <span>{deleteError}</span>
            </div>
          )}

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                setDeletingTarget(null)
                setDeleteError(null)
              }}
              disabled={deletingBusy}
            >
              Hủy
            </Button>
            <Button
              type="button"
              variant="destructive"
              onClick={() => void handleConfirmDelete()}
              disabled={deletingBusy}
            >
              {deletingBusy && <Loader2 className="size-4 animate-spin" />}
              Xác nhận xóa
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
