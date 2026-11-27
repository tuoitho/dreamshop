import { useEffect, useMemo, useRef, useState, type FormEvent } from "react"
import { Link, useLocation, useNavigate } from "react-router-dom"
import { DropdownMenu } from "radix-ui"
import {
  ArrowRight,
  ChevronDown,
  Heart,
  LayoutGrid,
  LogOut,
  Menu,
  Package,
  Search,
  ShoppingCart,
  User,
  UserPlus,
  X,
} from "lucide-react"
import { useCart } from "@/hooks/use-cart"
import { useCategories } from "@/hooks/use-categories"
import { useFavorites } from "@/hooks/use-favorites"
import { useAuth } from "@/hooks/use-auth"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { BrandLogo } from "@/components/layout/brand-logo"
import { NotificationBell } from "@/components/layout/notification-bell"
import { cn } from "@/lib/utils"

const TOP_NAV_LINKS = [
  { label: "Trang chủ", to: "/" },
  { label: "Hàng mới về", to: "/tim-kiem?sap-xep=moi-nhat" },
  { label: "Bán chạy", to: "/tim-kiem?sap-xep=pho-bien" },
  { label: "Khuyến mãi", to: "/tim-kiem?giam-gia=1" },
] as const

function isNavLinkActive(linkTo: string, pathname: string, search: string): boolean {
  if (linkTo === "/") {
    return pathname === "/"
  }
  const [targetPath, targetSearch = ""] = linkTo.split("?")
  if (pathname !== targetPath) {
    return false
  }
  const currentParams = new URLSearchParams(search)
  if (currentParams.get("danh-muc")) {
    return false
  }
  const targetParams = new URLSearchParams(targetSearch)
  if (targetParams.get("giam-gia") === "1") {
    return currentParams.get("giam-gia") === "1"
  }
  const targetSort = targetParams.get("sap-xep")
  if (targetSort) {
    return currentParams.get("sap-xep") === targetSort && currentParams.get("giam-gia") !== "1"
  }
  return false
}

export function SiteHeader() {
  const { totalQuantity, forbidden: cartForbidden } = useCart()
  const { categories } = useCategories()
  const { totalCount: favoriteCount, forbidden: favoritesForbidden } = useFavorites()
  const { isAuthenticated, user, logout } = useAuth()
  const navigate = useNavigate()
  const location = useLocation()
  const activeCategoryId = useMemo(
    () =>
      location.pathname === "/tim-kiem"
        ? new URLSearchParams(location.search).get("danh-muc") ?? ""
        : "",
    [location.pathname, location.search]
  )
  const activeCategory = useMemo(
    () => categories.find((cat) => cat.id === activeCategoryId) ?? null,
    [categories, activeCategoryId]
  )
  const urlQuery =
    location.pathname === "/tim-kiem"
      ? new URLSearchParams(location.search).get("q") ?? ""
      : ""
  const [query, setQuery] = useState(urlQuery)
  const [menuOpen, setMenuOpen] = useState(false)
  const menuRef = useRef<HTMLDivElement>(null)
  const toggleRef = useRef<HTMLButtonElement>(null)
  const displayName = user?.fullName.trim() || user?.email || "Hồ sơ"

  useEffect(() => {
    setQuery(urlQuery)
  }, [urlQuery])

  useEffect(() => {
    setMenuOpen(false)
  }, [location.pathname, location.search])

  useEffect(() => {
    function onPointerDown(event: PointerEvent) {
      const target = event.target as Node
      if (toggleRef.current?.contains(target)) {
        return
      }
      if (menuRef.current && !menuRef.current.contains(target)) {
        setMenuOpen(false)
      }
    }
    document.addEventListener("pointerdown", onPointerDown)
    return () => document.removeEventListener("pointerdown", onPointerDown)
  }, [])

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const q = query.trim()
    navigate(q ? `/tim-kiem?q=${encodeURIComponent(q)}` : "/tim-kiem")
  }

  async function handleLogout() {
    try {
      await logout()
    } catch {
      // Mutation error toast is shown by the HTTP interceptor; AuthProvider clears local session state in finally.
    } finally {
      setMenuOpen(false)
      navigate("/", { replace: true })
    }
  }

  return (
    <header className="sticky top-0 z-40 border-b border-border/80 bg-background/95 backdrop-blur-md">
      <div className="mx-auto flex h-[72px] max-w-7xl items-center gap-3 px-4 sm:gap-5">
        <div className="flex items-center gap-2">
          <Button
            ref={toggleRef}
            variant="ghost"
            size="icon"
            className="lg:hidden"
            aria-label="Mở menu"
            aria-expanded={menuOpen}
            onClick={() => setMenuOpen((open) => !open)}
          >
            <Menu />
          </Button>
          <Link to="/" aria-label="DreamShop — Trang chủ" className="flex items-center gap-2.5">
            <BrandLogo className="size-8" />
            <span className="hidden font-serif text-xl font-bold tracking-tight text-foreground sm:inline">
              DreamShop
            </span>
          </Link>
        </div>

        <form onSubmit={handleSubmit} className="relative flex-1 max-w-lg">
          <Search className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Tìm sản phẩm, thương hiệu..."
            className="h-10 rounded-full border-border/70 bg-surface-warm pl-10 pr-4 text-sm transition-colors focus-visible:border-primary/50 focus-visible:bg-background"
            aria-label="Tìm kiếm sản phẩm"
          />
        </form>

        <nav className="ml-auto flex items-center gap-1">
          {isAuthenticated ? (
            <DropdownMenu.Root>
              <DropdownMenu.Trigger asChild>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  aria-label={displayName}
                >
                  <User />
                  <span className="sr-only max-w-40 truncate md:not-sr-only md:inline">
                    {displayName}
                  </span>
                </Button>
              </DropdownMenu.Trigger>
              <DropdownMenu.Portal>
                <DropdownMenu.Content
                  align="end"
                  sideOffset={6}
                  className="z-50 min-w-44 rounded-lg border border-border bg-popover p-1 text-popover-foreground shadow-md"
                >
                  <DropdownMenu.Item
                    asChild
                    className="flex cursor-pointer select-none items-center gap-2 rounded-md px-2.5 py-1.5 text-sm outline-none focus:bg-muted focus:text-foreground data-[highlighted]:bg-muted data-[highlighted]:text-foreground"
                  >
                    <Link to="/profile">
                      <User className="size-4 text-muted-foreground" />
                      <span>Hồ sơ</span>
                    </Link>
                  </DropdownMenu.Item>
                  {!cartForbidden && (
                    <DropdownMenu.Item
                      asChild
                      className="flex cursor-pointer select-none items-center gap-2 rounded-md px-2.5 py-1.5 text-sm outline-none focus:bg-muted focus:text-foreground data-[highlighted]:bg-muted data-[highlighted]:text-foreground"
                    >
                      <Link to="/don-hang">
                        <Package className="size-4 text-primary" />
                        <span>Đơn mua</span>
                      </Link>
                    </DropdownMenu.Item>
                  )}
                  {!favoritesForbidden && (
                    <DropdownMenu.Item
                      asChild
                      className="flex cursor-pointer select-none items-center gap-2 rounded-md px-2.5 py-1.5 text-sm outline-none focus:bg-muted focus:text-foreground data-[highlighted]:bg-muted data-[highlighted]:text-foreground"
                    >
                      <Link to="/yeu-thich">
                        <Heart className="size-4 text-commerce" />
                        <span>Sản phẩm yêu thích</span>
                      </Link>
                    </DropdownMenu.Item>
                  )}
                  <DropdownMenu.Separator className="my-1 h-px bg-border" />
                  <DropdownMenu.Item
                    onSelect={() => {
                      void handleLogout()
                    }}
                    className="flex cursor-pointer select-none items-center gap-2 rounded-md px-2.5 py-1.5 text-sm text-destructive outline-none focus:bg-destructive/10 focus:text-destructive data-[highlighted]:bg-destructive/10 data-[highlighted]:text-destructive"
                  >
                    <LogOut className="size-4" />
                    <span>Đăng xuất</span>
                  </DropdownMenu.Item>
                </DropdownMenu.Content>
              </DropdownMenu.Portal>
            </DropdownMenu.Root>
          ) : (
            <Button variant="ghost" size="sm" asChild>
              <Link to="/login">
                <User />
                <span className="sr-only md:not-sr-only md:inline">Đăng nhập</span>
              </Link>
            </Button>
          )}
          {isAuthenticated && <NotificationBell enabled={isAuthenticated} />}
          {!favoritesForbidden && (
            <Button
              variant="ghost"
              size="icon"
              className="relative rounded-full text-commerce hover:bg-commerce/10 hover:text-commerce"
              asChild
              aria-label="Sản phẩm yêu thích"
            >
              <Link to="/yeu-thich">
                <Heart
                  className={cn(
                    "text-commerce transition-colors",
                    favoriteCount > 0 && "fill-commerce/15"
                  )}
                />
                {favoriteCount > 0 && (
                  <span className="absolute -top-0.5 -right-0.5 grid min-w-4 place-items-center rounded-full bg-commerce px-1 text-[0.6rem] font-bold text-commerce-foreground tabular-nums ring-2 ring-background">
                    {favoriteCount > 99 ? "99+" : favoriteCount}
                  </span>
                )}
              </Link>
            </Button>
          )}
          {!cartForbidden && (
            <Button
              variant="ghost"
              size="icon"
              className="relative rounded-full text-commerce hover:bg-commerce/10 hover:text-commerce"
              asChild
              aria-label="Giỏ hàng"
            >
              <Link to="/gio-hang">
                <ShoppingCart className="text-commerce" />
                {totalQuantity > 0 && (
                  <span className="absolute -top-0.5 -right-0.5 grid min-w-4 place-items-center rounded-full bg-commerce px-1 text-[0.6rem] font-bold text-commerce-foreground tabular-nums ring-2 ring-background">
                    {totalQuantity > 99 ? "99+" : totalQuantity}
                  </span>
                )}
              </Link>
            </Button>
          )}
        </nav>
      </div>

      <nav aria-label="Điều hướng chính" className="hidden border-t border-border/60 bg-background/90 lg:block">
        <div className="mx-auto flex max-w-7xl items-center gap-2 px-4 py-1.5">
          <DropdownMenu.Root>
            <DropdownMenu.Trigger asChild>
              <button
                type="button"
                data-testid="header-categories-trigger"
                aria-current={activeCategoryId ? "page" : undefined}
                className={cn(
                  "inline-flex cursor-pointer items-center gap-2 rounded-full border px-3.5 py-1.5 text-sm font-medium transition-colors outline-none focus-visible:ring-2 focus-visible:ring-primary/40",
                  activeCategoryId
                    ? "border-primary/40 bg-primary/10 font-semibold text-primary"
                    : "border-border/80 bg-card text-foreground hover:border-primary/40 hover:text-primary"
                )}
              >
                <LayoutGrid className="size-4" />
                <span>{activeCategory ? `Danh mục: ${activeCategory.name}` : "Danh mục"}</span>
                <ChevronDown className="size-3.5 text-muted-foreground" />
              </button>
            </DropdownMenu.Trigger>
            <DropdownMenu.Portal>
              <DropdownMenu.Content
                align="start"
                sideOffset={8}
                className="z-50 w-[560px] max-w-[calc(100vw-2rem)] overflow-hidden rounded-2xl border border-border bg-popover p-2 text-popover-foreground shadow-xl"
              >
                <div className="px-3 pt-1.5 pb-2 text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">
                  Danh mục sản phẩm
                </div>
                {categories.length > 0 ? (
                  <div className="grid max-h-[60vh] grid-cols-2 gap-1 overflow-y-auto">
                    {categories.map((category) => {
                      const isSelected = activeCategoryId === category.id
                      return (
                        <DropdownMenu.Item
                          key={category.id}
                          asChild
                          className={cn(
                            "flex cursor-pointer select-none items-start gap-3 rounded-xl px-3 py-2.5 outline-none transition-colors focus:bg-muted data-[highlighted]:bg-muted",
                            isSelected && "bg-primary/10 text-primary"
                          )}
                        >
                          <Link
                            to={`/tim-kiem?danh-muc=${encodeURIComponent(category.id)}`}
                            aria-current={isSelected ? "page" : undefined}
                          >
                            <span
                              aria-hidden="true"
                              className="mt-0.5 grid size-8 shrink-0 place-items-center rounded-lg bg-surface-warm text-base"
                            >
                              {category.emoji || "📦"}
                            </span>
                            <div className="min-w-0 flex-1">
                              <div className="flex items-center justify-between gap-2">
                                <span
                                  className={cn(
                                    "truncate text-sm font-medium",
                                    isSelected ? "font-semibold text-primary" : "text-foreground"
                                  )}
                                >
                                  {category.name}
                                </span>
                                <span className="shrink-0 rounded-full bg-muted px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground tabular-nums">
                                  {category.activeProductCount}
                                </span>
                              </div>
                              {category.description && (
                                <p className="mt-0.5 line-clamp-1 text-xs text-muted-foreground">
                                  {category.description}
                                </p>
                              )}
                            </div>
                          </Link>
                        </DropdownMenu.Item>
                      )
                    })}
                  </div>
                ) : (
                  <div className="px-3 py-6 text-center text-xs text-muted-foreground">
                    Chưa có danh mục nào.
                  </div>
                )}
                <DropdownMenu.Separator className="my-2 h-px bg-border" />
                <DropdownMenu.Item
                  asChild
                  className="flex cursor-pointer select-none items-center justify-between rounded-xl px-3 py-2 text-xs font-semibold text-primary outline-none transition-colors hover:bg-primary/5 focus:bg-primary/10 data-[highlighted]:bg-primary/10"
                >
                  <Link to="/tim-kiem">
                    <span>Xem tất cả sản phẩm</span>
                    <ArrowRight className="size-3.5" />
                  </Link>
                </DropdownMenu.Item>
              </DropdownMenu.Content>
            </DropdownMenu.Portal>
          </DropdownMenu.Root>

          <span aria-hidden="true" className="mx-1 h-4 w-px bg-border/80" />

          {TOP_NAV_LINKS.map((link) => {
            const active = isNavLinkActive(link.to, location.pathname, location.search)
            const isPromo = link.to.includes("giam-gia=1")
            return (
              <Link
                key={link.to}
                to={link.to}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "relative px-3 py-2 text-sm font-medium transition-colors",
                  isPromo ? "hover:text-commerce" : "hover:text-primary",
                  active
                    ? isPromo
                      ? "font-semibold text-commerce after:absolute after:inset-x-3 after:bottom-0 after:h-0.5 after:rounded-full after:bg-commerce"
                      : "font-semibold text-primary after:absolute after:inset-x-3 after:bottom-0 after:h-0.5 after:rounded-full after:bg-primary"
                    : isPromo
                      ? "text-commerce/90"
                      : "text-muted-foreground"
                )}
              >
                {link.label}
              </Link>
            )
          })}
        </div>
      </nav>

      {menuOpen && (
        <div
          ref={menuRef}
          className="max-h-[calc(100dvh-72px)] overflow-y-auto border-t bg-background lg:hidden"
        >
          <div className="flex items-center justify-between px-4 py-2">
            <span className="text-sm font-semibold">Khám phá</span>
            <Button
              variant="ghost"
              size="icon"
              aria-label="Đóng menu"
              onClick={() => setMenuOpen(false)}
            >
              <X />
            </Button>
          </div>
          <div className="grid gap-1 px-2 pb-2">
            {TOP_NAV_LINKS.map((link) => {
              const active = isNavLinkActive(link.to, location.pathname, location.search)
              const isPromo = link.to.includes("giam-gia=1")
              return (
                <Link
                  key={link.to}
                  to={link.to}
                  aria-current={active ? "page" : undefined}
                  className={cn(
                    "rounded-lg px-3 py-2 text-sm font-medium transition-colors",
                    active
                      ? isPromo
                        ? "bg-commerce-soft font-semibold text-commerce"
                        : "bg-primary/10 font-semibold text-primary"
                      : isPromo
                        ? "text-commerce/90 hover:bg-commerce-soft hover:text-commerce"
                        : "text-muted-foreground hover:bg-muted hover:text-foreground"
                  )}
                  onClick={() => setMenuOpen(false)}
                >
                  {link.label}
                </Link>
              )
            })}
          </div>
          {categories.length > 0 && (
            <div className="border-t px-2 py-2.5">
              <div className="px-3 pb-1.5 text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">
                Danh mục
              </div>
              <div className="grid grid-cols-2 gap-1">
                {categories.map((category) => {
                  const active = activeCategoryId === category.id
                  return (
                    <Link
                      key={category.id}
                      to={`/tim-kiem?danh-muc=${encodeURIComponent(category.id)}`}
                      aria-current={active ? "page" : undefined}
                      className={cn(
                        "flex items-center gap-2 rounded-lg px-3 py-2 text-sm font-medium hover:bg-muted hover:text-foreground",
                        active ? "bg-primary/10 font-semibold text-primary" : "text-muted-foreground"
                      )}
                      onClick={() => setMenuOpen(false)}
                    >
                      <span aria-hidden="true">{category.emoji || "📦"}</span>
                      <span className="truncate">{category.name}</span>
                    </Link>
                  )
                })}
              </div>
            </div>
          )}
          <div className="grid gap-1 border-t px-2 py-3">
            {isAuthenticated ? (
              <>
                <Link
                  to="/profile"
                  className="flex items-center gap-2 rounded-lg px-3 py-2 text-sm font-medium text-foreground hover:bg-muted"
                  onClick={() => setMenuOpen(false)}
                >
                  <User className="size-4 text-muted-foreground" />
                  <span>Hồ sơ cá nhân</span>
                </Link>
                {!cartForbidden && (
                  <Link
                    to="/don-hang"
                    className="flex items-center gap-2 rounded-lg px-3 py-2 text-sm font-medium text-foreground hover:bg-muted"
                    onClick={() => setMenuOpen(false)}
                  >
                    <Package className="size-4 text-primary" />
                    <span>Đơn mua</span>
                  </Link>
                )}
                {!favoritesForbidden && (
                  <Link
                    to="/yeu-thich"
                    className="flex items-center gap-2 rounded-lg px-3 py-2 text-sm font-medium text-foreground hover:bg-muted"
                    onClick={() => setMenuOpen(false)}
                  >
                    <Heart className="size-4 text-commerce" />
                    <span>Sản phẩm yêu thích</span>
                  </Link>
                )}
                <button
                  type="button"
                  onClick={() => void handleLogout()}
                  className="flex items-center gap-2 rounded-lg px-3 py-2 text-left text-sm font-medium text-destructive hover:bg-destructive/10"
                >
                  <LogOut className="size-4" />
                  <span>Đăng xuất tài khoản</span>
                </button>
              </>
            ) : (
              <>
                <Link
                  to="/login"
                  className="flex items-center gap-2 rounded-lg px-3 py-2 text-sm font-medium text-foreground hover:bg-muted"
                  onClick={() => setMenuOpen(false)}
                >
                  <User className="size-4 text-muted-foreground" />
                  <span>Đăng nhập tài khoản</span>
                </Link>
                <Link
                  to="/register"
                  className="flex items-center gap-2 rounded-lg px-3 py-2 text-sm font-medium text-muted-foreground hover:bg-muted hover:text-foreground"
                  onClick={() => setMenuOpen(false)}
                >
                  <UserPlus className="size-4" />
                  <span>Tạo tài khoản mới</span>
                </Link>
              </>
            )}
          </div>
        </div>
      )}
    </header>
  )
}
