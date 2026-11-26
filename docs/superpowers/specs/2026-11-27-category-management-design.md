# Category Management & Full-Stack Frontend Synchronization Design

Date: 2026-11-27
Status: Approved (Approach B)
Mode Lock: **Mode 2: Shape-Locked Mock E2E** (`contracts/http-snapshots/*.json` + `make verify SERVICE=e2e`)

## 1. Intent & Why

Product categories are currently static text duplicated across three disconnected places:
1. `catalog_db.products` stores denormalized `category_id` and `category_name` columns without a `categories` table or referential integrity; Admin metrics compute categories via `GROUP BY category_id`.
2. `ecommerce-fe` hardcodes 8 categories in `src/data/products.ts` and 4 navigation links in `src/components/layout/site-header.tsx`.
3. `admin-fe` merges static `CATEGORY_PRESETS` in `src/lib/categories.ts` with product metrics in `product-drawer.tsx`, `products-page.tsx`, and `inventory-page.tsx`.

As a result, creating or renaming a category does not propagate across existing products, Storefront navigation/filters do not reflect admin changes, and operators cannot manage category display order, descriptions, emojis, or visibility.

This design promotes **Category** into a first-class normalized entity owned by `catalog-service`, adds dedicated `category.*` RBAC permissions in `identity-service`, exposes storefront and admin APIs through `bff-service` and Kong, and synchronizes both `admin-fe` and `ecommerce-fe` completely off the live API while deleting static category definitions.

## 2. Approaches Considered

| Approach | Summary | Trade-offs |
|---|---|---|
| **A. Flat 1-level categories + reuse `product.*` RBAC** | Normalized `categories` table, `/categories` admin page, reuse `product.*` permissions. | Compact scope (no `identity-service` changes), but cannot separate category managers from product editors. |
| **B. Flat 1-level categories + dedicated `category.*` RBAC *(Selected)*** | Same normalized `categories` model and full-stack sync as A, plus dedicated `category.view`, `category.create`, `category.update`, `category.delete` permissions in `identity-service`. | Clean separation of RBAC responsibilities aligned with `product.*`, `inventory.*`, `order.admin.*`, `review.admin.*`; requires provider-first rollout (`identity-service` before `catalog-service`). |
| **C. Hierarchical parent–child categories** | Self-referencing `parent_id`, recursive filtering, mega-menu tree UI. | High UX and query complexity unnecessary for current single-level storefront layout. |

**Decision:** Approach B provides clean RBAC separation for category administration alongside `product.*`, `inventory.*`, `order.admin.*`, and `review.admin.*`, while normalizing `catalog_db` directly without legacy `products.category_name` shims.

## 3. Recorded Decisions & Domain Rules

1. **Normalized Schema (`catalog_db` — Migration `000008_create_categories.up.sql`):**
   - Create `categories` table:
     - `id text primary key` (URL-safe slug matching `^[a-z0-9][a-z0-9-]{1,63}$`, auto-generated from Vietnamese name when omitted on create; immutable after create)
     - `name text not null` (1–100 chars)
     - `emoji text not null default '📦'` (0–16 chars)
     - `description text not null default ''` (0–300 chars)
     - `sort_order integer not null default 0`
     - `is_active boolean not null default true`
     - `created_at timestamptz not null default now()`
     - `updated_at timestamptz not null default now()`
   - Seed the 8 canonical categories (`dien-thoai`, `laptop`, `tai-nghe`, `dong-ho`, `thoi-trang`, `gia-dung`, `lam-dep`, `sach`) with `sort_order` 10..80 (`ON CONFLICT (id) DO NOTHING`), and backfill any additional `category_id` already present in `products` so FK creation never fails on existing data.
   - Add foreign key `products.category_id REFERENCES categories(id) ON DELETE RESTRICT`.
   - **Drop `products.category_name`** directly in migration `000008`.
   - Every product read (`GetByID`, `Search`, `ListAdmin`, `ListInventoryItems`) joins `categories c ON c.id = p.category_id` and projects `c.name` as `category_name` so renames propagate instantaneously without N+1 RPCs for `cart-service`, `order-service`, or `bff-service`.
   - `CreateProduct` and `UpdateProduct` resolve category exclusively by `category_id`; missing `category_id` returns `CATEGORY_NOT_FOUND` (HTTP `400` / `404` as appropriate — `INVALID_REQUEST` or `CATEGORY_NOT_FOUND` mapped to `400 Bad Request` on product mutation or `404 Not Found` on category target; specifically `CATEGORY_NOT_FOUND` -> HTTP `404` on `/admin/categories/{id}` and HTTP `400` with code `CATEGORY_NOT_FOUND` when referenced inside product create/update, or consistent `404`/`400`: we map gRPC `NotFound` with reason `CATEGORY_NOT_FOUND` to HTTP `404` on category endpoints and `400` / `404` clearly documented — for uniformity across BFF error handlers, `ErrCategoryNotFound` maps to HTTP `404` `CATEGORY_NOT_FOUND` on category endpoints and `400` `CATEGORY_NOT_FOUND` on product create/update so form submission treats unknown category as a client input error).
2. **Visibility & Deletion Semantics:**
   - **Hidden category (`is_active = false`):**
     - Excluded from `GET /api/v1/storefront/categories` (vanishes from Header, Home, Search filters, Footer).
     - Storefront `SearchProducts` filters `p.deleted_at IS NULL AND c.is_active = true`, so products inside a hidden category do not appear in Storefront search or home listings.
     - `GetByID` remains unfiltered so Admin, Cart, and Order lookups continue working cleanly for existing orders/items.
   - **Delete category (`DELETE /api/v1/admin/categories/{id}`):**
     - Enforced by DB `ON DELETE RESTRICT` + explicit check. If any product (active or soft-deleted) references the category, deletion is rejected with `FailedPrecondition` / `CATEGORY_IN_USE` (HTTP `409 Conflict`, carrying `errors.productCount` metadata) instructing the admin to move products or hide the category instead.
3. **RBAC Permissions (`identity-service` — Migration `V15__add_category_permissions.sql`):**
   - Add protected system permissions: `category.view`, `category.create`, `category.update`, `category.delete`.
   - Grant all 4 to `ADMIN` (`SUPER_ADMIN` inherits all permissions dynamically).
   - Authorization rules in `catalog-service`:
     - `ListStorefrontCategories`: public (unauthenticated).
     - `ListAdminCategories`: `authorizeAny(category.view, product.view, inventory.view)` so product and inventory operators can still populate category dropdowns without needing full category-management navigation access.
     - `CreateCategory`: `category.create`.
     - `UpdateCategory`: `category.update`.
     - `DeleteCategory`: `category.delete`.
   - `admin-fe`: `/categories` sidebar link and route require `category.view`; create/edit/toggle/delete buttons gate on `category.create`, `category.update`, `category.delete`.
4. **Protobuf Contract (`contracts/proto/catalog/v1/catalog.proto`):**
   - Strictly additive changes so `make verify SERVICE=contracts` (`buf lint`, `buf breaking`) stays green:
     - New message `Category` (`id`, `name`, `emoji`, `description`, `sort_order`, `is_active`, `active_product_count`, `total_product_count`, `created_at`, `updated_at`).
     - New RPCs on `CatalogService`:
       - `ListStorefrontCategories(ListStorefrontCategoriesRequest) returns (ListStorefrontCategoriesResponse)`
       - `ListAdminCategories(ListAdminCategoriesRequest) returns (ListAdminCategoriesResponse)`
       - `CreateCategory(CreateCategoryRequest) returns (CreateCategoryResponse)`
       - `UpdateCategory(UpdateCategoryRequest) returns (UpdateCategoryResponse)`
       - `DeleteCategory(DeleteCategoryRequest) returns (DeleteCategoryResponse)`
     - Existing `category_name` fields in `CreateProductRequest` / `UpdateProductRequest` remain in proto (additive compatibility for `buf breaking`) and are ignored by `catalog-service`; `category_name` in read responses is always resolved from `categories.name`.
5. **Public REST & Kong Routes:**
   - Public Storefront: `GET /api/v1/storefront/categories` → `{ "data": { "items": [...] }, "message": "Categories retrieved." }` (added to `storefront-api` route in `kong.yaml` and `kong-production.yaml`).
   - Protected Admin:
     - `GET /api/v1/admin/categories`
     - `POST /api/v1/admin/categories`
     - `PUT /api/v1/admin/categories/{id}`
     - `DELETE /api/v1/admin/categories/{id}`
     - Dedicated `admin-categories-api` route in `kong.yaml` and `kong-production.yaml` with `caller-context`.
6. **Frontend Architecture & Static Data Removal:**
   - **Delete `admin-fe/src/lib/categories.ts`** (`CATEGORY_PRESETS`). All category dropdowns (`ProductDrawer`, `ProductsPage`, `InventoryPage`) load from `listAdminCategories()`. `ProductDrawer` removes `categoryName` field completely and submits only `categoryId`.
   - **Delete `ecommerce-fe/src/data/products.ts`**. Introduce `CategoriesProvider` + `useCategories()` in `ecommerce-fe`, mounted in `main.tsx`, fetching `GET /api/v1/storefront/categories` once.
   - `SiteHeader` dynamically renders top 4 active categories between `Trang chủ` and `Khuyến mãi`.
   - `HomePage` dynamically renders `primaryCategories = categories.slice(0, 4)`, `secondaryCategories = categories.slice(4)`, and category tabs.
   - `SearchPage` dynamically renders sidebar category filters and active category title.
   - `SiteFooter` dynamically renders `categories.slice(0, 6)`.
   - `OverviewPage` uses `ListAdminProducts.categories`, which now queries `categories` ordered by `sort_order ASC, id ASC`.

## 4. Surface Map, Change Impact & Dependency Order

**Dependency & Rollout Order:**
`identity-service` → `contracts` → `catalog-service` → `bff-service` + `deployments/kong` → (`cart-service` & `order-service` verification) → `admin-fe` & `ecommerce-fe` → `e2e`

| Surface | Impact Class | Owned Paths | Verification Gate |
|---|---|---|---|
| `identity-service` | DIRECT, INFRA, TEST | `services/identity-service/src/main/resources/db/migration/V15__add_category_permissions.sql`, `RbacPermissions.java`, identity persistence/migration tests | `make verify SERVICE=identity-service` |
| `contracts` | CONTRACT | `contracts/proto/catalog/v1/catalog.proto`, generated `contracts/go/catalog/v1/*`, `contracts/java/.../catalog/v1/*` | `make verify SERVICE=contracts` |
| `catalog-service` | DIRECT, INFRA, TEST | `services/catalog-service/internal/store/migrations/000008_create_categories.up.sql`, `internal/domain/*`, `internal/store/*`, `internal/grpc/*` | `make verify SERVICE=catalog-service` |
| `bff-service` + Kong | DIRECT, CONTRACT, INFRA, TEST | `services/bff-service/internal/catalog/*`, `internal/http/*`, `cmd/server/main.go`, `internal/config/kong_*_test.go`, `deployments/kong/kong.yaml`, `deployments/kong/kong-production.yaml`, `contracts/http-snapshots/bff-storefront.json`, `contracts/http-snapshots/bff-admin.json` | `make verify SERVICE=bff-service` |
| `cart-service`, `order-service` | DEPENDENT (inspect & verify only) | No code edits expected; verify generated contract compatibility | `make verify SERVICE=cart-service`, `make verify SERVICE=order-service` |
| `admin-fe` | DIRECT, TEST | `admin-fe/src/pages/categories-page.tsx`, `admin-fe/src/App.tsx`, `admin-fe/src/components/layout/admin-shell.tsx`, `admin-fe/src/pages/products-page.tsx`, `product-drawer.tsx`, `inventory-page.tsx`, `admin-fe/src/lib/{api,types,error-messages}.ts`, delete `admin-fe/src/lib/categories.ts` | `make verify SERVICE=admin-fe` |
| `ecommerce-fe` | DIRECT, TEST | `ecommerce-fe/src/context/categories-provider.tsx`, `hooks/use-categories.ts`, `main.tsx`, `lib/api.ts`, `components/layout/{site-header,site-footer}.tsx`, `pages/{home-page,search-page}.tsx`, delete `ecommerce-fe/src/data/products.ts` | `make verify SERVICE=ecommerce-fe` |
| `e2e` | TEST | `e2e/tests/mode2/**` (update existing specs + add category management & storefront sync specs) | `make verify SERVICE=e2e` |

## 5. Acceptance Criteria & Verification Matrix

| ID | Acceptance Criterion | Verification Level |
|---|---|---|
| AC-1 | `identity-service` Flyway `V15` creates system permissions `category.view`, `category.create`, `category.update`, `category.delete` and grants them to `ADMIN` (and dynamically to `SUPER_ADMIN`, not `CUSTOMER`). | `unit/slice` (`make verify SERVICE=identity-service`) |
| AC-2 | `contracts/proto/catalog/v1/catalog.proto` defines category messages and RPCs additively with synced Go & Java generated code and passes `buf lint` & `buf breaking`. | `unit/slice` (`make verify SERVICE=contracts`) |
| AC-3 | `catalog_db` migration `000008` creates `categories`, seeds 8 default categories + backfills existing product categories, enforces FK `ON DELETE RESTRICT`, and drops `products.category_name`. | `unit/slice` (`make verify SERVICE=catalog-service`) |
| AC-4 | Renaming a category updates `category_name` immediately on all product reads (`GetByID`, `Search`, `ListAdmin`, `ListInventoryItems`); hiding a category (`is_active = false`) excludes it from `ListStorefrontCategories` and hides its products from storefront `Search`; deleting a category referenced by any product fails with `CATEGORY_IN_USE`. | `unit/slice` (`make verify SERVICE=catalog-service`) |
| AC-5 | `bff-service` exposes `GET /api/v1/storefront/categories` and CRUD `/api/v1/admin/categories`, maps errors cleanly to repository error envelope, updates Kong dev & prod routes + config tests, and locks golden snapshots in `bff-storefront.json` & `bff-admin.json`. | `unit/slice` (`make verify SERVICE=bff-service`) |
| AC-6 | `admin-fe` provides `/categories` management page gated by `category.*` permissions, deletes static `CATEGORY_PRESETS`, removes `categoryName` from product forms, and loads live categories in `ProductDrawer`, `ProductsPage`, and `InventoryPage`. | `unit/slice` + `mock-e2e` (`make verify SERVICE=admin-fe`, `make verify SERVICE=e2e`) |
| AC-7 | `ecommerce-fe` deletes static `src/data/products.ts` and dynamically syncs Header, Home, Search, and Footer categories from `GET /api/v1/storefront/categories`. | `unit/slice` + `mock-e2e` (`make verify SERVICE=ecommerce-fe`, `make verify SERVICE=e2e`) |
| AC-8 | Dependent services (`cart-service`, `order-service`) build and pass tests cleanly against regenerated contracts; repository boundary check passes (`make check-boundaries`). | `unit/slice` (`make verify SERVICE=cart-service`, `make verify SERVICE=order-service`) |
