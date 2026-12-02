# Design: Order History Upgrade, Search, Tab Counts & Full Product Snapshot

- **Date:** 2026-11-27
- **Status:** Draft (pending approval)
- **Mode Lock (E2E):** Mode 2 — Shape-Locked Mock E2E (`contracts/http-snapshots/bff-orders.json`, gate `make verify SERVICE=e2e`)

## 1. Intent & Why

Customers reviewing their purchase history in `ecommerce-fe` currently face three gaps:

1. **No product snapshot view**: Clicking a purchased item on `/don-hang` does nothing, while clicking it on `/don-hang/:orderId` jumps straight to the live product page (`/san-pham/:id`). If a seller later edits prices, descriptions, specs, or images—or soft-deletes the product—the buyer cannot inspect what the product actually looked like when they placed the order.
2. **No tab counts or search on `/don-hang`**: Customers with many orders cannot see how many orders sit in each fulfillment status tab without clicking through every tab, and cannot search their purchased orders by product name, variant, or order code.
3. **Basic order history presentation**: `/don-hang` renders flat cards with minimal visual hierarchy, missing order timestamps, clear action hierarchy, and contextual empty states.

This design solves all three by persisting a rich product snapshot at checkout time in `order-service`, extending customer order listing with search and per-status counts, adding a dedicated product snapshot page with a direct link to the live product page, and upgrading the `/don-hang` experience.

## 2. Goals, Non-Goals & Anti-Goals

### Goals
- Persist rich product snapshot fields (`shortDescription`, `description`, `details`, `images`, `videos`, `originalPrice`) in `order_items` when an order is created, using the catalog response `OrderSagaOrchestrator` already fetches.
- Expose a stable `itemId` on every `OrderItem` and expose `productSnapshot` on single-order reads (`GetOrder` and `AdminGetOrder`) while keeping list responses (`ListOrders`) lightweight.
- Support case-insensitive customer order search (`q` query parameter on `GET /api/v1/orders`) matching order code, item product name, variant label, brand, or SKU ID.
- Return per-status `statusCounts` from `GET /api/v1/orders` scoped to the caller and active search query (ignoring the active status filter), enabling accurate counts on every status tab including "Tất cả".
- Provide a dedicated product snapshot page at `/don-hang/:orderId/san-pham/:itemId` modeled after `ProductDetailPage`, with a clear "Bản chụp sản phẩm tại thời điểm đặt hàng" banner and a prominent **"Xem trực tiếp"** action navigating to `/san-pham/:productId`.
- Gracefully render older orders created before rich snapshot persistence using the existing basic snapshot columns (`expectedName`, `imageUrl`, `variantLabel`, `brand`, `categoryName`, `unitPrice`, `quantity`, `expectedProductVersion`).
- Redesign `/don-hang` ("Đơn mua của tôi") for clearer visual hierarchy, search bar, tabbed counts, clickable order items, and distinct empty states.

### Non-Goals
- Backfilling rich descriptions/galleries for historical orders already in `order_items` (past product revisions cannot be reconstructed reliably; graceful fallback handles legacy orders).
- Adding full-text Vietnamese accent-insensitive search (`unaccent` / Elasticsearch); standard PostgreSQL case-insensitive substring matching (`LOWER(...) LIKE ...`) is sufficient for per-user order history.
- Redesigning `admin-fe` order screens or adding a snapshot route in `admin-fe`.
- Changing Kong routes or introducing new public REST endpoints (all backend changes extend existing `GET /api/v1/orders` and `GET /api/v1/orders/{orderId}`).

### Anti-Goals
- **Never fetch live catalog data to fill the snapshot page.** The snapshot page must strictly reflect immutable order-time data owned by `order-service`; navigating to live data happens only when the user clicks **"Xem trực tiếp"**.
- **Do not bloat `ListOrders` or `idempotency_records.response_json`** with full product descriptions and media arrays.
- **Do not break existing `GET /api/v1/orders` or `GET /api/v1/orders/{orderId}` consumers.** All protobuf and JSON changes are strictly additive.

## 3. Constraints

- **Service boundaries (`docs/adr/001-service-boundaries.md`)**: `order-service` owns `order_items` and reads product details exclusively via `CatalogService.GetProduct` private gRPC during checkout; no cross-service DB access or HTTP calls.
- **Public ingress (`docs/adr/008-hybrid-rest-bff-grpc-transcoding.md`)**: `ecommerce-fe` talks only to BFF via Kong (`/api/v1/orders` and `/api/v1/orders/{orderId}`).
- **Backward compatibility (`docs/steering/api-contracts.md`)**: All proto additions must pass `buf lint` and `buf breaking`. JSON additions must be additive and reflected in `contracts/http-snapshots/bff-orders.json`.
- **Media retention (`docs/adr/012-minio-presigned-product-media-uploads.md`)**: Amend ADR-012 so product media assets that have ever been `ATTACHED` to a product are retained on MinIO even when removed during `UpdateProduct` (matching `SoftDeleteProduct` retention), ensuring order snapshot URLs remain valid permanently. The `catalog-service` sweeper continues reclaiming abandoned `PENDING` uploads (and any `ORPHANED` review media). Frontend still provides graceful `onError` fallbacks for both images and videos.
- **Visual alignment**: UI updates in `ecommerce-fe` must harmonize with TechShop's design tokens in `ecommerce-fe/src/index.css` (`Be Vietnam Pro` + `Lora`, `#388224` primary, `#f4f8f1` warm surface, `#d32f2f` commerce price accent, dark-mode compatible).

## 4. Approaches Considered

### Approach A (Selected): Dedicated Snapshot Route + `product_snapshot JSONB` + Server Search & Counts
- Store rich snapshot attributes in a single nullable `JSONB` column (`product_snapshot`) on `order_items` (Flyway `V5`), matching `order-service`'s existing JSONB convention (`idempotency_records.response_json`, `outbox_events.payload`).
- Populate `productSnapshot` in `GetOrder` / `AdminGetOrder` only; omit it from `ListOrders` and `CreateOrderResponse` to keep list payloads and idempotency records compact.
- Add `query` to `ListOrdersRequest` and `status_counts` to `ListOrdersResponse` following the existing `AdminListOrders` pattern.
- Render product snapshots on a dedicated route `/don-hang/:orderId/san-pham/:itemId` whose layout mirrors `ProductDetailPage`, with browser navigation/refresh support and direct **"Xem trực tiếp"** links.

### Approach B (Rejected): Modal/Drawer Snapshot + Separate Columns + Full Payload in `ListOrders`
- Add multiple discrete columns (`short_description`, `description`, `original_price_minor`, `details_json`, `images_json`) to `order_items` and return them in both `ListOrders` and `GetOrder`.
- Open a modal/drawer over `/don-hang` or `/don-hang/:orderId` without changing URL.
- **Why rejected**: A constrained modal feels cramped compared to a full product detail page, lacks bookmarkable/back-navigable URLs, and inflates every `ListOrders` response with descriptions and media arrays for every item across all returned orders.

## 5. Architecture & Detailed Design

### 5.1 Contract Changes (`contracts/proto/order/v1/order.proto`)

All additions are additive and backward-compatible:

1. New message `OrderItemProductSnapshot`:
   ```protobuf
   message OrderItemProductSnapshot {
     string short_description = 1;
     string description = 2;
     repeated string details = 3;
     repeated string images = 4;
     repeated string videos = 5;
     ecommerce.common.v1.Money original_price = 6;
   }
   ```
2. Extend `OrderItem`:
   ```protobuf
   string item_id = 16;
   // Populated on single-order reads (GetOrder / AdminGetOrder); omitted on list and create responses.
   OrderItemProductSnapshot product_snapshot = 17;
   ```
3. Extend `ListOrdersRequest`:
   ```protobuf
   // Case-insensitive substring match against order code, product name, variant label, brand, or SKU ID.
   string query = 5;
   ```
4. Extend `ListOrdersResponse`:
   ```protobuf
   // Order count per status for the same user and query, ignoring the status filter.
   map<string, int64> status_counts = 6;
   ```

### 5.2 Persistence & Domain (`services/order-service`)

1. **Flyway migration `V5__add_order_item_product_snapshot.sql`**:
   ```sql
   ALTER TABLE order_items
       ADD COLUMN product_snapshot JSONB;
   ```
   Existing rows retain `NULL`, signaling legacy items without extended snapshot details.
2. **Entity (`OrderItemEntity`)**:
   - Add:
     ```java
     @JdbcTypeCode(SqlTypes.JSON)
     @Column(name = "product_snapshot", columnDefinition = "jsonb")
     private String productSnapshotJson;
     ```
3. **Capture at order creation (`OrderSagaOrchestrator`)**:
   - During the existing `CatalogGrpcAdapter.getProduct(productId)` verification loop, build `OrderItemProductSnapshot` from `live` (`GetProductResponse`) and `variant` (`ProductVariant`):
     - `short_description`: `live.getShortDescription()`
     - `description`: `live.getDescription()`
     - `details`: `live.getDetailsList()`
     - `images`: build deduplicated ordered gallery starting with `variant.getImageUrl()` (if non-blank and not already first) followed by `live.getImagesList()` (so the purchased variant image is prominently featured while preserving the full gallery). If `live.getImagesList()` is empty and `imageUrl` is non-blank, include `[imageUrl]`.
     - `videos`: `live.getVideosList()`
     - `original_price`: if `variant.hasOriginalPrice()` and `variant.getOriginalPrice().getAmountMinor() > 0`, use `variant.getOriginalPrice()`; else if `live.hasOriginalPrice()` and `live.getOriginalPrice().getAmountMinor() > 0`, use `live.getOriginalPrice()`.
   - Serialize via `JsonFormat.printer().omittingInsignificantWhitespace().print(snapshot)` into `productSnapshotJson`.
   - Note: `IdempotencyService.computeFingerprint` does not change, and `CreateOrderResponse` continues to omit `product_snapshot`, keeping `idempotency_records.response_json` unchanged in size.
4. **Mapping (`OrderProtoMapper`)**:
   - Always populate `item_id` from `item.getId().toString()` (when non-null).
   - `toOrderDetail(OrderEntity order)` (list & create responses): leaves `product_snapshot` unset.
   - `toOrderDetail(OrderEntity order, List<OrderStatusHistoryEntity> history)` (single-order `GetOrder` / `AdminGetOrder`): parses `item.getProductSnapshotJson()` via `JsonFormat.parser().ignoringUnknownFields()` when non-blank and sets `product_snapshot` on `OrderItem`. If a stored JSON payload is ever malformed, log a warning and omit `product_snapshot` rather than failing the order read.
5. **Customer search & status counts (`OrderRepository`, `OrderQueryService`, `OrderGrpcService`)**:
   - Trim `query`; treat blank as unfiltered. Reject overly long queries (> 120 chars) or truncate/validate gracefully (return `INVALID_ARGUMENT` if `query.length() > 120`? Simpler and friendlier: trim and cap or validate max 120 chars in BFF with `400 INVALID_PARAMETER` or safely pass trimmed string up to 120 chars — decision: BFF validates `len(q) <= 120` returning `400 INVALID_PARAMETER`, and `order-service` trims and escapes `\`, `%`, `_`).
   - Escape LIKE wildcards (`\`, `%`, `_`) and lowercase the search pattern (`likePattern = "%" + escapedLower + "%"`) before querying.
   - JPQL queries in `OrderRepository`:
     - Search orders for a user (with optional `statusFilter`):
       ```sql
       SELECT o FROM OrderEntity o
       WHERE o.userId = :userId
         AND (:status IS NULL OR o.status = :status)
         AND (:pattern = '' OR LOWER(o.orderCode) LIKE :pattern ESCAPE '\'
              OR EXISTS (
                  SELECT 1 FROM OrderItemEntity i
                  WHERE i.order = o
                    AND (
                      LOWER(i.productName) LIKE :pattern ESCAPE '\'
                      OR LOWER(i.variantLabel) LIKE :pattern ESCAPE '\'
                      OR LOWER(i.brand) LIKE :pattern ESCAPE '\'
                      OR LOWER(i.skuId) LIKE :pattern ESCAPE '\'
                    )
              ))
       ORDER BY o.createdAt DESC
       ```
     - Count orders per status for a user under the same search predicate (ignoring `statusFilter`):
       ```sql
       SELECT o.status AS status, COUNT(o) AS total
       FROM OrderEntity o
       WHERE o.userId = :userId
         AND (:pattern = '' OR LOWER(o.orderCode) LIKE :pattern ESCAPE '\'
              OR EXISTS (
                  SELECT 1 FROM OrderItemEntity i
                  WHERE i.order = o
                    AND (
                      LOWER(i.productName) LIKE :pattern ESCAPE '\'
                      OR LOWER(i.variantLabel) LIKE :pattern ESCAPE '\'
                      OR LOWER(i.brand) LIKE :pattern ESCAPE '\'
                      OR LOWER(i.skuId) LIKE :pattern ESCAPE '\'
                    )
              ))
       GROUP BY o.status
       ```
   - `OrderQueryService.listOrders(rawUserId, rawStatus, rawQuery, page, pageSize)`:
     - Initializes `status_counts` with `0L` for every `OrderStatus.values()`, then overwrites with query counts (identical to `OrderAdminQueryService`).
   - `OrderGrpcService.listOrders`: forwards `request.getQuery()`.

### 5.3 Product Media Retention (`services/catalog-service` & ADR-012)

- **ADR amendment (`docs/adr/012-minio-presigned-product-media-uploads.md`)**: Document that product media assets previously `ATTACHED` to a product are retained permanently (not transitioned to `ORPHANED` on `UpdateProduct`) so historical order snapshots can always render product images/videos as purchased. Abandoned `PENDING` uploads (and review-side `ORPHANED` media) continue to be swept on schedule.
- **Store update (`services/catalog-service/internal/store/admin.go`)**: In `reconcileMediaAssets`, remove the `isUpdate` branch that marks previously `ATTACHED` product media as `ORPHANED` when omitted from `UpdateProduct`. Because `status` remains `ATTACHED` with `product_id = $1` and `expires_at = NULL`, the object stays on MinIO, cannot be attached to a different product, and can still be re-referenced by the same product if edited back. No database schema migration is required in `catalog-service`.

### 5.4 BFF Adaptation (`services/bff-service`)

1. **gRPC client (`services/bff-service/internal/order/client.go`)**:
   - Update `ListOrders(ctx, userID, statusFilter, query string, page, pageSize int32)` to forward `Query: query`.
2. **HTTP handler (`services/bff-service/internal/http/orders.go`)**:
   - `GET /api/v1/orders`:
     - Read optional query param `q` (`strings.TrimSpace(q.Get("q"))`). Validate `len([]rune(searchQuery)) <= 120` (else `400 INVALID_PARAMETER`).
     - Include `statusCounts: map[string]int64` in `orderListDataJSON` (initialized to empty map if nil).
   - `orderItemJSON`:
     - Add `ItemID string` (`json:"itemId,omitempty"`).
     - Add `ProductSnapshot *orderItemProductSnapshotJSON` (`json:"productSnapshot,omitempty"`):
       ```go
       type orderItemProductSnapshotJSON struct {
           ShortDescription string   `json:"shortDescription,omitempty"`
           Description      string   `json:"description,omitempty"`
           Details          []string `json:"details"`
           Images           []string `json:"images"`
           Videos           []string `json:"videos,omitempty"`
           OriginalPrice    int64    `json:"originalPrice,omitempty"`
       }
       ```
     - Map `productSnapshot` only when `it.GetProductSnapshot() != nil` (non-nil on `GetOrder` / `AdminGetOrder` for orders with rich snapshots; omitted on `ListOrders` and legacy orders).
3. **Golden HTTP Snapshot (`contracts/http-snapshots/bff-orders.json`)**:
   - Update `services/bff-service/internal/http/contract_snapshot_test.go` so `orders_list_200` locks `statusCounts` and `itemId`, and `orders_detail_200` locks `itemId` + `productSnapshot` (and re-record `contracts/http-snapshots/bff-orders.json` using the snapshot generator test).

### 5.5 Frontend (`ecommerce-fe`)

1. **Types & API (`ecommerce-fe/src/lib/types.ts`, `ecommerce-fe/src/lib/api.ts`)**:
   - Add `OrderItemProductSnapshot` interface (`shortDescription?`, `description?`, `details: string[]`, `images: string[]`, `videos?: string[]`, `originalPrice?: number`).
   - Extend `OrderItemSnapshot` with optional `itemId?: string` and `productSnapshot?: OrderItemProductSnapshot`.
   - Extend `OrderListResult` with optional `statusCounts?: Record<string, number>`.
   - Extend `listOrders` params with `q?: string` (sent as `q` query param when non-empty after trim).

2. **Route (`ecommerce-fe/src/App.tsx`)**:
   - Add authenticated route:
     `/don-hang/:orderId/san-pham/:itemId` → `<RequireAuth><OrderProductSnapshotPage /></RequireAuth>`.
   - Helper for generating item snapshot path:
     `buildOrderItemSnapshotPath(orderId, item)` uses `item.itemId || item.skuId`.

3. **Upgraded "Đơn mua của tôi" (`ecommerce-fe/src/pages/orders-page.tsx`)**:
   - **Header & Unified Command Bar**:
     - Clean header with title "Đơn mua của tôi", concise subtitle, and total order summary.
     - Search input with `Search` icon, placeholder `"Tìm theo tên sản phẩm, phân loại hoặc mã đơn hàng..."`, debounced (300ms) + immediate submit on Enter, clear (`X`) button, and active search indicator. Changing search resets `page` to `1`.
     - Horizontal status tab bar (`ORDER_STATUS_TABS`) with count badge on every tab:
       - "Tất cả" count = sum of all values in `statusCounts` (falls back to `totalItems` when `statusCounts` is absent and no status filter is active).
       - Specific status tabs show `statusCounts[tab.value] ?? 0`.
       - Counts update dynamically with the active search query `q` so users immediately see which statuses have matches.
   - **Redesigned Order Cards**:
     - *Card Header*: Order code (`font-mono`), formatted purchase date/time (`vi-VN`), payment method badge, carrier/tracking pill (if shipped), and semantic status badge.
     - *Clickable Order Items*: Each item row links directly to `/don-hang/:orderId/san-pham/:itemId` (clicking thumbnail, title, or row opens the product snapshot page), displays a subtle "Xem bản chụp" cue, variant label, unit price × quantity, and line total.
     - *Card Footer*: Item count + total amount (`text-commerce tabular-nums`) on the left; prioritized action buttons on the right (Pay MoMo when `PENDING_PAYMENT`, Review when `DELIVERED`, Cancel when cancellable, "Xem chi tiết").
     - After cancelling an order, re-fetch the current page (`loadOrders`) so both the filtered list and `statusCounts` remain accurate.
   - **Contextual Empty States**:
     - Active search query with 0 results → show search term and "Xóa tìm kiếm" button.
     - Active status filter with 0 results → show status label and "Xem tất cả đơn hàng" button.
     - Truly no orders → show "Chưa có đơn hàng nào" and "Khám phá sản phẩm" CTA.

4. **Order Detail Page (`ecommerce-fe/src/pages/order-detail-page.tsx`)**:
   - Clicking an item thumbnail or title navigates to `/don-hang/:orderId/san-pham/:itemId` (product snapshot view) instead of jumping directly to the live product page.
   - Add a clear secondary link **"Xem trực tiếp"** (`to="/san-pham/${item.productId}"`) alongside each item, keeping the existing **"Đánh giá sản phẩm"** link when `order.status === "DELIVERED"`.

5. **New Product Snapshot Page (`ecommerce-fe/src/pages/order-product-snapshot-page.tsx`)**:
   - Loads `getOrder(orderId)` and locates the target item by `item.itemId === itemId || item.skuId === itemId`.
   - **Snapshot Archive Banner** (top of page):
     - Clearly states *"Bản chụp sản phẩm tại thời điểm đặt hàng"* with order code (linked to `/don-hang/:orderId`), order timestamp, and product version (`Phiên bản #v{expectedProductVersion}`).
     - Prominent **"Xem trực tiếp"** button (`Link` to `/san-pham/${item.productId}`) to inspect the current live product page.
   - **Product Detail-Style Layout (2-column desktop, stacked mobile)**:
     - *Left column — Media Gallery*: Main image frame + clickable thumbnail strip populated from `productSnapshot.images` (deduplicated, falling back to `[item.imageUrl]` or `ProductImage` placeholder). Also displays video thumbnails/players if `productSnapshot.videos` is non-empty.
     - *Right column — Purchase & Product Summary*:
       - Eyebrow: Brand & Category (`brand` • `categoryName`).
       - Title: `item.expectedName` (`font-serif`).
       - Price box: `unitPrice` in `--commerce` red, crossed-out `originalPrice` and discount percentage badge when `originalPrice > unitPrice`, plus line total summary (`unitPrice × quantity = lineTotal`).
       - Purchased configuration card: Selected variant (`variantLabel`), SKU (`skuId`), quantity purchased (`quantity`), and order status badge.
       - Short description (`productSnapshot.shortDescription`) when present.
       - Action buttons: Primary **"Xem trực tiếp"** (`/san-pham/:productId`) + Outline **"Quay lại đơn hàng"** (`/don-hang/:orderId`) + optional **"Đánh giá sản phẩm"** when `order.status === "DELIVERED"`.
     - *Below — Specifications & Full Description*:
       - Highlights / Specifications (`productSnapshot.details`) rendered as structured bullet items.
       - Full description (`productSnapshot.description`) with preserved line breaks (`whitespace-pre-line`).
       - **Legacy fallback notice**: When `productSnapshot` is absent (or has no description/details/gallery), show a calm informational card explaining that this older order only stored basic product information at checkout time, with a direct **"Xem trực tiếp"** link.
   - **Error / Not Found states**:
     - Invalid `orderId` or unauthorized order → error card with link back to `/don-hang`.
     - Valid order but `itemId` not found in `order.items` → friendly "Không tìm thấy sản phẩm trong đơn hàng này" card with link back to `/don-hang/:orderId`.

### 5.6 What Is Left to the Builder
- Exact spacing, responsive breakpoints, icon choices, and Tailwind utility classes within TechShop's token palette (`ecommerce-fe/src/index.css`).
- Exact helper extraction (e.g., shared date formatter or `buildOrderItemSnapshotPath` helper under `ecommerce-fe/src/lib/`).
- Exact Go/Java test fixture wording and pagination edge-case assertions.

## 6. Surface Map, Ownership & Dependency Order

**Execution order:** `contracts` → `catalog-service` (independent media retention) + `order-service` → `bff-service` → `ecommerce-fe` → `e2e`

| Order | Surface | Impact Class | Owned Paths | Gate Command |
| --- | --- | --- | --- | --- |
| 1 | `contracts` | `CONTRACT` | `contracts/proto/order/v1/order.proto`, generated Go/Java modules under `contracts/go/order/v1` and `contracts/java` | `make verify SERVICE=contracts` |
| 2 | `catalog-service` | `DIRECT`, `TEST` | `docs/adr/012-minio-presigned-product-media-uploads.md`, `services/catalog-service/internal/store/admin.go`, `services/catalog-service/internal/store/*_test.go` | `make verify SERVICE=catalog-service` |
| 3 | `order-service` | `DIRECT`, `INFRA`, `TEST` | `services/order-service/src/main/resources/db/migration/V5__add_order_item_product_snapshot.sql`, `services/order-service/src/main/java/com/ecommerce/order/**`, `services/order-service/src/test/java/com/ecommerce/order/**` | `make verify SERVICE=order-service` |
| 4 | `bff-service` | `DEPENDENT`, `CONTRACT`, `TEST` | `services/bff-service/internal/order/client.go`, `services/bff-service/internal/order/client_test.go`, `services/bff-service/internal/http/orders.go`, `services/bff-service/internal/http/orders_test.go`, `services/bff-service/internal/http/contract_snapshot_test.go`, `contracts/http-snapshots/bff-orders.json` | `make verify SERVICE=bff-service` |
| 5 | `ecommerce-fe` | `DIRECT`, `TEST` | `ecommerce-fe/src/lib/types.ts`, `ecommerce-fe/src/lib/api.ts`, `ecommerce-fe/src/App.tsx`, `ecommerce-fe/src/pages/orders-page.tsx`, `ecommerce-fe/src/pages/orders-page.test.tsx`, `ecommerce-fe/src/pages/order-detail-page.tsx`, `ecommerce-fe/src/pages/order-detail-page.test.tsx`, `ecommerce-fe/src/pages/order-product-snapshot-page.tsx`, `ecommerce-fe/src/pages/order-product-snapshot-page.test.tsx` | `make verify SERVICE=ecommerce-fe` |
| 6 | `e2e` | `TEST` | `e2e/tests/mode2/storefront-orders-snapshot.spec.ts` | `make verify SERVICE=e2e` |

**Dependents inspected and intentionally unchanged:** `admin-fe`, `inventory-service`, `cart-service`, `payment-service`, `notification-service`, `identity-service`, `deployments/kong/`.

## 7. Acceptance Criteria & Verification Matrix

**Mode Lock:** Mode 2 — Shape-Locked Mock E2E (`contracts/http-snapshots/bff-orders.json`).

| ID | Acceptance Criterion | Verification Level |
| --- | --- | --- |
| AC-1 | Creating an order captures rich `product_snapshot` (`shortDescription`, `description`, `details`, `images`, `videos`, `originalPrice`) from live catalog into `order_items.product_snapshot` JSONB; `GetOrder` returns `itemId` and `productSnapshot`, while `ListOrders` returns `itemId` without `productSnapshot`. | `unit/slice` (`order-service` Maven tests + Testcontainers) |
| AC-2 | Legacy `order_items` rows with `product_snapshot IS NULL` serialize cleanly on `GetOrder` and `ListOrders` without errors. | `unit/slice` (`order-service`) |
| AC-3 | `ListOrders` filters orders case-insensitively by `query` across order code, item product name, variant label, brand, and SKU ID without duplicate rows, and returns accurate `statusCounts` for the same user and query ignoring the status filter. | `unit/slice` (`order-service` + `bff-service`) |
| AC-4 | BFF `GET /api/v1/orders` forwards `q`, rejects `q` > 120 characters with `400 INVALID_PARAMETER`, returns `statusCounts`, and `GET /api/v1/orders/{orderId}` maps `itemId` and `productSnapshot`; golden snapshot `contracts/http-snapshots/bff-orders.json` stays locked. | `unit/slice` (`bff-service` Go tests + snapshot lock) |
| AC-5 | `/don-hang` displays count badges on every status tab (including "Tất cả"), searches orders by product name/order code with debounce and clear action, refreshes counts after cancellation, and renders upgraded cards and contextual empty states. | `unit/slice` (`ecommerce-fe` Vitest) + `mock-e2e` (`e2e` Mode 2) |
| AC-6 | Clicking a product item on `/don-hang` or `/don-hang/:orderId` opens `/don-hang/:orderId/san-pham/:itemId`, rendering full snapshot gallery, pricing, variant/SKU, description, specs, snapshot banner, and a **"Xem trực tiếp"** link to `/san-pham/:productId` (with graceful legacy fallback when `productSnapshot` is absent and `onError` fallback for media). | `unit/slice` (`ecommerce-fe` Vitest) + `mock-e2e` (`e2e` Mode 2) |
| AC-7 | Updating a product in `catalog-service` to remove/replace images or videos keeps previously `ATTACHED` product media retained (not marked `ORPHANED` or swept), while unattached `PENDING` uploads continue to be swept after expiration; ADR-012 documents the retention policy. | `unit/slice` (`catalog-service` Go tests) |
