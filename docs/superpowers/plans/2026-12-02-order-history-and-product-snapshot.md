# Order History Upgrade, Search, Tab Counts & Full Product Snapshot Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Persist rich product snapshots at checkout (with permanent media retention in `catalog-service`), add server-side search and per-status counts to customer order history, provide a dedicated product snapshot page with a "Xem trực tiếp" link, and upgrade the "Đơn mua của tôi" page in `ecommerce-fe`.

**Architecture:** Additive protobuf changes in `contracts/proto/order/v1/order.proto` flow provider-first through `order-service` (Flyway `V5` `JSONB` column, `EXISTS`-based search + `GROUP BY` status counts) and independently `catalog-service` (retaining previously `ATTACHED` product media per amended ADR-012), then `bff-service` (REST adaptation + locked golden snapshot `contracts/http-snapshots/bff-orders.json`), then `ecommerce-fe` (new `/don-hang/:orderId/san-pham/:itemId` route and upgraded `/don-hang`), verified by Mode 2 Playwright E2E.

**Tech Stack:** Protocol Buffers (`buf`), Go 1.24 (`catalog-service`, `bff-service`), Java 21 / Spring Boot / Flyway / PostgreSQL / Testcontainers (`order-service`), React / TypeScript / Vite / Vitest (`ecommerce-fe`), Playwright Mode 2 (`e2e`).

**Spec:** [docs/superpowers/specs/2026-11-27-order-history-and-product-snapshot-design.md](../specs/2026-11-27-order-history-and-product-snapshot-design.md)

## Global Constraints

- **Compatibility:** All protobuf and JSON changes are strictly additive; `buf lint`, `buf breaking` against `main`, and `make check-boundaries` must pass. Never hand-edit generated files under `contracts/go/` or `contracts/java/`.
- **Service boundaries:** `order-service` reads catalog data only via existing private gRPC `CatalogService.GetProduct`; `ecommerce-fe` calls only Kong/BFF (`/api/v1/orders`, `/api/v1/orders/{orderId}`); snapshot page never fetches live catalog data.
- **Payload discipline:** `product_snapshot` is returned only on single-order reads (`GetOrder`, `AdminGetOrder`) and omitted from `ListOrders` and `CreateOrderResponse`. Customer endpoints must never leak `refundLastError`, `refundActorType`, or `refundReason`.
- **Naming & REST envelope:** Protobuf uses `lower_snake_case`, JSON/TS use `camelCase`, DB uses `snake_case`, REST responses preserve `{ "data": ..., "message": "..." }` and standard error envelope.
- **Design system:** `ecommerce-fe` harmonizes with `ecommerce-fe/src/index.css` (`Be Vietnam Pro`, `Lora`, `--primary`, `--surface-warm`, `--commerce`, dark mode).
- **Mode Lock (E2E):** Mode 2 — Shape-Locked Mock E2E (`contracts/http-snapshots/bff-orders.json`, gate `make verify SERVICE=e2e`). Do not downgrade or change mode without user approval.

## Review Focus

1. **LIKE wildcard injection (`%`, `_`, `\`) in customer search `q`:** Searching `%` or `_` must be escaped and match literally rather than returning all orders (pinned in Task 4).
2. **Multi-item order duplication on search:** An order with 2+ items matching `q` must appear once in `items` and count once in `totalItems` and `statusCounts` (pinned in Task 4).
3. **Legacy `NULL` and malformed `product_snapshot` JSONB:** Old rows with `NULL` snapshot or corrupted JSON must not break `GetOrder` (pinned in Task 3).
4. **Query length & payload boundaries:** BFF rejects `q` > 120 runes with `400 INVALID_PARAMETER`; `ListOrders` omits `productSnapshot` while `GetOrder` includes it; customer responses omit internal admin refund fields (pinned in Task 5).
5. **Cancellation count/list sync & legacy/media fallback on FE:** Cancelling an order on `/don-hang` refreshes list and `statusCounts`; broken image/video URLs and legacy orders without `productSnapshot` render graceful fallbacks on `/don-hang/:orderId/san-pham/:itemId` (pinned in Tasks 6 & 7).

---

## Surface Map & Dependency Order

`contracts` → `catalog-service` + `order-service` → `bff-service` → `ecommerce-fe` → `e2e`

| Task | Surface | Gate |
| --- | --- | --- |
| Task 1 | `contracts` | `make verify SERVICE=contracts` |
| Task 2 | `catalog-service` | `make verify SERVICE=catalog-service` |
| Task 3, Task 4 | `order-service` | `make verify SERVICE=order-service` |
| Task 5 | `bff-service` | `make verify SERVICE=bff-service` |
| Task 6, Task 7 | `ecommerce-fe` | `make verify SERVICE=ecommerce-fe` |
| Task 8 | `e2e` | `make verify SERVICE=e2e` |

---

### Task 1: Extend `order.proto` Contract & Regenerate Go/Java Modules

**Surface:** `contracts` | **Gate:** `make verify SERVICE=contracts`

**Files:**
- Modify: `contracts/proto/order/v1/order.proto`
- Regenerate (via `buf generate`, never hand-edit): `contracts/go/order/v1/**`, `contracts/java/**`

**Interfaces:**
- Produces protobuf types:
  - `OrderItemProductSnapshot { string short_description = 1; string description = 2; repeated string details = 3; repeated string images = 4; repeated string videos = 5; ecommerce.common.v1.Money original_price = 6; }`
  - `OrderItem`: adds `string item_id = 16;` and `OrderItemProductSnapshot product_snapshot = 17;`
  - `ListOrdersRequest`: adds `string query = 5;`
  - `ListOrdersResponse`: adds `map<string, int64> status_counts = 6;`

- [ ] **Step 1: Add additive protobuf message and fields to `contracts/proto/order/v1/order.proto`**

Add `OrderItemProductSnapshot` above `OrderItem`, add fields `16` and `17` to `OrderItem`, field `5` (`query`) to `ListOrdersRequest`, and field `6` (`status_counts`) to `ListOrdersResponse`.

- [ ] **Step 2: Format, lint, breaking-check, and regenerate Go & Java contracts**

Run: `buf format -w contracts/proto/order/v1/order.proto && buf generate`
Expected: Exit 0; generated Go and Java files updated under `contracts/go/order/v1/` and `contracts/java/`.

- [ ] **Step 3: Run contract verification gate**

Run: `make verify SERVICE=contracts`
Expected: Exit 0 (`buf lint`, `buf breaking`, sync check, boundary check all pass).

- [ ] **Step 4: Commit**

```bash
git add contracts/proto/order/v1/order.proto contracts/go/order/v1 contracts/java
git commit -m "feat(contracts): add order item product snapshot, search query, and status counts"
```

---

### Task 2: Retain Attached Product Media Across Edits & Amend ADR-012

**Surface:** `catalog-service` | **Gate:** `make verify SERVICE=catalog-service`

**Files:**
- Modify: `docs/adr/012-minio-presigned-product-media-uploads.md`
- Modify: `services/catalog-service/internal/store/admin.go:576-592`
- Test: `services/catalog-service/internal/store/store_test.go:510-555`

**Interfaces:**
- Consumes: `reconcileMediaAssets` in `services/catalog-service/internal/store/admin.go`
- Produces: Previously `ATTACHED` product media stays `ATTACHED` (with `product_id` and `expires_at = NULL`) when removed during `UpdateProduct`, so historical order snapshot URLs remain permanently readable on MinIO while abandoned `PENDING` uploads still sweep.

- [ ] **Step 1: Update failing test in `services/catalog-service/internal/store/store_test.go`**

In the media lifecycle test around line 510–555 where `repo.Update` removes `img2` and `vid1` from `laptop-pro-m4`:
- Assert that after `Update`, `img2` and `vid1` remain `domain.MediaStatusAttached` with `expires_at == nil` (not `ORPHANED`), and running `SweepExpiredMedia` does **not** remove `img2` or `vid1`, while an expired `PENDING` upload is still swept.
- Also assert that re-attaching `img2` back to `laptop-pro-m4` succeeds, while attempting to attach `img2` to a different product still returns `domain.ErrMediaAlreadyAttached`.

- [ ] **Step 2: Run focused test to verify it fails**

Run: `go test -v ./services/catalog-service/internal/store -run TestMedia` (or the exact test name around line 510 of `store_test.go`)
Expected: FAIL because `reconcileMediaAssets` currently transitions removed product media to `ORPHANED`.

- [ ] **Step 3: Update `reconcileMediaAssets` in `services/catalog-service/internal/store/admin.go` and amend `docs/adr/012-minio-presigned-product-media-uploads.md`**

- In `services/catalog-service/internal/store/admin.go`: remove the `if isUpdate` `UPDATE product_media_assets SET status = 'ORPHANED' ...` block in `reconcileMediaAssets` (and remove unused `isUpdate` / `orphanGrace` parameter or variable if no longer used in that function).
- In `docs/adr/012-minio-presigned-product-media-uploads.md`: document the retention amendment — product media once `ATTACHED` is retained across `UpdateProduct` edits (matching `SoftDeleteProduct`) so historical order snapshots retain valid media URLs; the background sweeper continues reclaiming expired `PENDING` uploads and any `ORPHANED` review media.

- [ ] **Step 4: Run focused test and surface gate**

Run: `make verify SERVICE=catalog-service`
Expected: Exit 0.

- [ ] **Step 5: Commit**

```bash
git add docs/adr/012-minio-presigned-product-media-uploads.md services/catalog-service/internal/store/admin.go services/catalog-service/internal/store/store_test.go
git commit -m "feat(catalog): retain attached product media across edits for order snapshots"
```

---

### Task 3: Persist Rich `product_snapshot` JSONB & Map Single-Order vs List Views in `order-service`

**Surface:** `order-service` | **Gate:** focused Maven tests (full `make verify SERVICE=order-service` runs at end of Task 4)

**Files:**
- Create: `services/order-service/src/main/resources/db/migration/V5__add_order_item_product_snapshot.sql`
- Modify: `services/order-service/src/main/java/com/ecommerce/order/persistence/OrderItemEntity.java`
- Modify: `services/order-service/src/main/java/com/ecommerce/order/application/OrderSagaOrchestrator.java`
- Modify: `services/order-service/src/main/java/com/ecommerce/order/application/OrderProtoMapper.java`
- Test: `services/order-service/src/test/java/com/ecommerce/order/application/OrderSagaOrchestratorTest.java`
- Test: `services/order-service/src/test/java/com/ecommerce/order/persistence/OrderMigrationAndLockingTest.java` (or `OrderGrpcIntegrationTest.java`)

**Interfaces:**
- Consumes: `OrderItemProductSnapshot` and `OrderItem.{item_id, product_snapshot}` from Task 1.
- Produces:
  - Flyway column `order_items.product_snapshot JSONB` (nullable).
  - `OrderItemEntity.productSnapshotJson` (`@JdbcTypeCode(SqlTypes.JSON)`).
  - `OrderProtoMapper.toOrderDetail(OrderEntity)` sets `item_id`, omits `product_snapshot`.
  - `OrderProtoMapper.toOrderDetail(OrderEntity, List<OrderStatusHistoryEntity>)` sets `item_id` AND parses `product_snapshot` (logging warning & omitting on malformed JSON; omitting on `NULL`/blank).

- [ ] **Step 1: Write failing unit & mapper tests**

In `OrderSagaOrchestratorTest.java` (and/or a focused `OrderProtoMapperTest.java`):
- `createOrderCapturesRichProductSnapshotIntoOrderItem`: mock `CatalogGrpcAdapter.getProduct` returning `shortDescription`, `description`, `details`, `images` (`["img-1", "img-2"]`), `videos` (`["vid-1"]`), `originalPrice` (250000), and variant with `imageUrl = "img-variant"` and `originalPrice` (220000). Assert saved `OrderItemEntity.productSnapshotJson` contains deduplicated `images` starting with `"img-variant"`, then `"img-1"`, `"img-2"`, plus `shortDescription`, `description`, `details`, `videos`, and variant's `originalPrice` (220000). Assert `CreateOrderResponse` has `itemId` set and `hasProductSnapshot() == false`.
- `mapperIncludesProductSnapshotOnlyOnSingleOrderRead`: verify `OrderProtoMapper.toOrderDetail(order)` omits `productSnapshot` while `OrderProtoMapper.toOrderDetail(order, history)` populates `itemId` and `productSnapshot`.
- `mapperHandlesNullAndMalformedProductSnapshotGracefully`: verify `NULL`/blank and malformed JSON in `productSnapshotJson` do not throw and result in `hasProductSnapshot() == false`.

- [ ] **Step 2: Run focused tests to verify they fail**

Run: `mvn -pl contracts,services/order-service test-compile && mvn -pl services/order-service test -Dtest=OrderSagaOrchestratorTest,OrderProtoMapperTest`
Expected: FAIL (missing `productSnapshotJson` / mapping behavior).

- [ ] **Step 3: Create migration `V5`, update `OrderItemEntity`, `OrderSagaOrchestrator`, and `OrderProtoMapper`**

- Create `services/order-service/src/main/resources/db/migration/V5__add_order_item_product_snapshot.sql`:
  ```sql
  ALTER TABLE order_items
      ADD COLUMN product_snapshot JSONB;
  ```
- In `OrderItemEntity.java`: add `@JdbcTypeCode(SqlTypes.JSON) @Column(name = "product_snapshot", columnDefinition = "jsonb") private String productSnapshotJson;`.
- In `OrderSagaOrchestrator.java`: build `OrderItemProductSnapshot` from `live` and `variant` (variant image first if non-blank, then deduplicated `live.getImagesList()`, fallback to `[imageUrl]` if empty; variant `originalPrice` if `> 0`, else product `originalPrice` if `> 0`) and serialize via `JsonFormat.printer().omittingInsignificantWhitespace().print(snapshot)`.
- In `OrderProtoMapper.java`:
  - Always set `itemId` when `item.getId() != null`.
  - Add boolean `includeProductSnapshot` helper parameter: `false` in `toOrderDetail(OrderEntity)`, `true` in `toOrderDetail(OrderEntity, List<OrderStatusHistoryEntity>)`. Parse with `JsonFormat.parser().ignoringUnknownFields()`; catch `InvalidProtocolBufferException`, log a warning with `orderId`/`itemId`, and omit `product_snapshot`.

- [ ] **Step 4: Run focused tests to verify they pass**

Run: `mvn -pl services/order-service test -Dtest=OrderSagaOrchestratorTest,OrderProtoMapperTest`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add services/order-service/src/main/resources/db/migration/V5__add_order_item_product_snapshot.sql services/order-service/src/main/java/com/ecommerce/order/persistence/OrderItemEntity.java services/order-service/src/main/java/com/ecommerce/order/application/OrderSagaOrchestrator.java services/order-service/src/main/java/com/ecommerce/order/application/OrderProtoMapper.java services/order-service/src/test/java/com/ecommerce/order/
git commit -m "feat(order): persist rich product snapshot JSONB and map on single-order reads"
```

---

### Task 4: Add Customer Order Search & `statusCounts` in `order-service`

**Surface:** `order-service` | **Gate:** `make verify SERVICE=order-service`

**Files:**
- Modify: `services/order-service/src/main/java/com/ecommerce/order/persistence/OrderRepository.java`
- Modify: `services/order-service/src/main/java/com/ecommerce/order/application/OrderQueryService.java`
- Modify: `services/order-service/src/main/java/com/ecommerce/order/grpc/OrderGrpcService.java`
- Test: `services/order-service/src/test/java/com/ecommerce/order/grpc/OrderGrpcIntegrationTest.java`

**Interfaces:**
- Consumes: `ListOrdersRequest.query` and `ListOrdersResponse.status_counts` from Task 1.
- Produces:
  - `OrderQueryService.listOrders(String rawUserId, String rawStatus, String rawQuery, int page, int pageSize)` returning `ListOrdersResponse` with `status_counts` initialized for all `OrderStatus` values and filtered by `rawQuery` (ignoring `rawStatus`).

- [ ] **Step 1: Write failing integration tests in `OrderGrpcIntegrationTest.java`**

Add tests covering:
- `listOrdersFiltersByProductNameVariantOrderCodeWithoutDuplicatesAndReturnsStatusCounts`:
  - Seed 3 orders for `userA` (e.g., 1 `CONFIRMED` with 2 items both containing `"Nova X15"` in productName, 1 `DELIVERED` with `"AirPods Pro"`, 1 `CANCELLED` with `"Nova X15"`) and 1 order for `userB` with `"Nova X15"`.
  - Query `userA` with `query = "nova x15"`, `status = "CONFIRMED"` → returns 1 order (no duplicate row despite 2 matching items), `totalItems == 1`, `statusCounts["CONFIRMED"] == 1`, `statusCounts["CANCELLED"] == 1`, `statusCounts["DELIVERED"] == 0`, and never includes `userB`'s order.
  - Query `userA` with `query = "ORD-..."` (orderCode substring), variant label, brand, and SKU ID → matches accurately.
  - Query `userA` with `query = "%"` or `"_"` → treated literally (returns 0 items, does not wildcard-match all orders).
- `getOrderReturnsRichProductSnapshotWhileListOrdersOmitsIt`: verify `GetOrder` returns `itemId` and `productSnapshot` (with `description`, `details`, `images`, `originalPrice`), while `ListOrders` returns `itemId` with `hasProductSnapshot() == false`, and a legacy row with `product_snapshot = NULL` returns cleanly on `GetOrder`.

- [ ] **Step 2: Run focused integration test to verify it fails**

Run: `mvn -pl services/order-service test -Dtest=OrderGrpcIntegrationTest`
Expected: FAIL (missing `query` forwarding, search query, and `statusCounts`).

- [ ] **Step 3: Implement repository search/count queries, `OrderQueryService`, and `OrderGrpcService`**

- In `OrderRepository.java`: add `searchByUserId(UUID userId, OrderStatus status, String pattern, Pageable pageable)` and `countByUserIdAndStatus(UUID userId, String pattern)` using the `EXISTS (SELECT 1 FROM OrderItemEntity i WHERE i.order = o AND ...)` JPQL from Spec §5.2 with `ESCAPE '\'`.
- In `OrderQueryService.java`: update `listOrders(String rawUserId, String rawStatus, String rawQuery, int page, int pageSize)` to trim `rawQuery`, escape `\`, `%`, `_`, build `likePattern = trimmed.isEmpty() ? "" : "%" + escaped.toLowerCase(Locale.ROOT) + "%"`, call `searchByUserId`, initialize `status_counts` with `0L` for all `OrderStatus.values()`, and populate from `countByUserIdAndStatus(userId, likePattern)`.
- In `OrderGrpcService.java`: forward `request.getQuery()` to `queryService.listOrders(...)`.

- [ ] **Step 4: Run `order-service` surface verification gate**

Run: `make verify SERVICE=order-service`
Expected: Exit 0 (all Maven unit + Testcontainers integration tests pass).

- [ ] **Step 5: Commit**

```bash
git add services/order-service/
git commit -m "feat(order): add customer order search and per-status counts"
```

---

### Task 5: Adapt `bff-service` for Search, `statusCounts`, `itemId`, `productSnapshot` & Update Golden Snapshot

**Surface:** `bff-service` | **Gate:** `make verify SERVICE=bff-service`

**Files:**
- Modify: `services/bff-service/internal/order/client.go`
- Modify: `services/bff-service/internal/order/client_test.go`
- Modify: `services/bff-service/internal/http/orders.go`
- Modify: `services/bff-service/internal/http/orders_test.go`
- Modify: `services/bff-service/internal/http/contract_snapshot_test.go`
- Modify: `services/bff-service/cmd/server/main_test.go`
- Update (via `UPDATE_CONTRACT_SNAPSHOTS=1`): `contracts/http-snapshots/bff-orders.json`

**Interfaces:**
- Consumes: Task 1 generated Go package `ecommerce.local/contracts/go/order/v1`.
- Produces REST shapes:
  - `GET /api/v1/orders?page=&pageSize=&status=&q=` → `data: { items, page, pageSize, totalItems, totalPages, statusCounts }` (`400 INVALID_PARAMETER` if `len([]rune(q)) > 120`).
  - `GET /api/v1/orders/{orderId}` → each item includes `itemId` and optional `productSnapshot: { shortDescription?, description?, details, images, videos?, originalPrice? }`.

- [ ] **Step 1: Write failing tests in `client_test.go` and `orders_test.go`**

- In `services/bff-service/internal/order/client_test.go`: assert `client.ListOrders(ctx, "user-1", "CONFIRMED", "Nova", 1, 10)` sends `Query: "Nova"` over gRPC and returns `StatusCounts`.
- In `services/bff-service/internal/http/orders_test.go`:
  - Assert `GET /api/v1/orders?q=Nova%20X15&status=CONFIRMED` forwards `query = "Nova X15"` and returns `data.statusCounts` (non-nil map).
  - Assert `GET /api/v1/orders?q=<121 chars>` returns `400` with `code == "INVALID_PARAMETER"`.
  - Assert `GET /api/v1/orders/{orderId}` serializes `itemId` and `productSnapshot` (`shortDescription`, `description`, `details`, `images`, `videos`, `originalPrice`) when present, omits `productSnapshot` when nil, and still strips `refundLastError`/`refundActorType`/`refundReason`.

- [ ] **Step 2: Run focused Go tests to verify they fail**

Run: `go test ./services/bff-service/internal/order/... ./services/bff-service/internal/http/...`
Expected: FAIL (signature mismatch / missing fields).

- [ ] **Step 3: Implement BFF client, HTTP handler, and update `main_test.go` fake**

- In `services/bff-service/internal/order/client.go`: update `ListOrders(ctx context.Context, userID, statusFilter, query string, page, pageSize int32)` and pass `Query: query`.
- In `services/bff-service/cmd/server/main_test.go`: update `fakeOrderClient.ListOrders` signature.
- In `services/bff-service/internal/http/orders.go`:
  - Add `orderItemProductSnapshotJSON` struct (`Details` and `Images` initialized to non-nil slices `[]string{}` when `productSnapshot != nil`).
  - Add `ItemID` (`json:"itemId,omitempty"`) and `ProductSnapshot *orderItemProductSnapshotJSON` (`json:"productSnapshot,omitempty"`) to `orderItemJSON`.
  - Add `StatusCounts map[string]int64` (`json:"statusCounts"`) to `orderListDataJSON`.
  - In `OrdersHandler.list`: read `searchQuery := strings.TrimSpace(q.Get("q"))`, reject `len([]rune(searchQuery)) > 120` with `400 INVALID_PARAMETER`, forward `searchQuery`, and set `StatusCounts` (default empty map).
  - In `newOrderDetailJSON`: map `ItemID: it.GetItemId()` and map `ProductSnapshot` only when `it.GetProductSnapshot() != nil`.
- In `services/bff-service/internal/http/contract_snapshot_test.go`:
  - Update `orderDetailFixture` / `TestContractSnapshotsBFFOrdersDomain`: set `ItemId: "item-1"` on items, set `StatusCounts` in `listFn`, and attach `ProductSnapshot` (`shortDescription`, `description`, `details`, `images`, `videos`, `originalPrice`) on `getFn` (and NOT on `listFn` or `createFn`).

- [ ] **Step 4: Re-record golden snapshot `contracts/http-snapshots/bff-orders.json` and run `bff-service` gate**

Run:
```powershell
$env:UPDATE_CONTRACT_SNAPSHOTS="1"; go test ./services/bff-service/internal/http -run TestContractSnapshotsBFFOrdersDomain; Remove-Item Env:UPDATE_CONTRACT_SNAPSHOTS
make verify SERVICE=bff-service
```
Expected: Exit 0; inspect `git diff contracts/http-snapshots/bff-orders.json` to confirm `statusCounts`, `itemId`, and `productSnapshot` (on `orders_detail_200` only) match the spec.

- [ ] **Step 5: Commit**

```bash
git add services/bff-service/ contracts/http-snapshots/bff-orders.json
git commit -m "feat(bff): support order search, status counts, and product snapshot mapping"
```

---

### Task 6: Update `ecommerce-fe` Order Types, API, `OrderProductSnapshotPage` & `OrderDetailPage`

**Surface:** `ecommerce-fe` | **Gate:** focused Vitest tests (full `make verify SERVICE=ecommerce-fe` runs at end of Task 7)

**Files:**
- Modify: `ecommerce-fe/src/lib/types.ts`
- Modify: `ecommerce-fe/src/lib/api.ts`
- Create: `ecommerce-fe/src/lib/order-snapshot.ts`
- Modify: `ecommerce-fe/src/App.tsx`
- Create: `ecommerce-fe/src/pages/order-product-snapshot-page.tsx`
- Create: `ecommerce-fe/src/pages/order-product-snapshot-page.test.tsx`
- Modify: `ecommerce-fe/src/pages/order-detail-page.tsx`
- Modify: `ecommerce-fe/src/pages/order-detail-page.test.tsx`

**Interfaces:**
- Consumes: BFF REST contract from Task 5.
- Produces:
  - `OrderItemProductSnapshot` type, `OrderItemSnapshot.{itemId?, productSnapshot?}`, `OrderListResult.statusCounts?`.
  - `listOrders(params?: { page?: number; pageSize?: number; status?: string; q?: string }, signal?: AbortSignal)`.
  - `buildOrderItemSnapshotPath(orderId: string, item: Pick<OrderItemSnapshot, "itemId" | "skuId">): string` in `ecommerce-fe/src/lib/order-snapshot.ts`.
  - `formatOrderDateTime(iso?: string): string` in `ecommerce-fe/src/lib/order-snapshot.ts`.
  - Authenticated route `/don-hang/:orderId/san-pham/:itemId` rendering `OrderProductSnapshotPage`.

- [ ] **Step 1: Write failing Vitest tests for `OrderProductSnapshotPage` and updated `OrderDetailPage`**

- Create `ecommerce-fe/src/pages/order-product-snapshot-page.test.tsx`:
  - `rendersFullProductSnapshotWithGalleryPricingSpecsAndLiveLink`: mocks `getOrder` returning an item with `itemId`, `productSnapshot` (`shortDescription`, `description`, `details`, `images` with 2 URLs, `originalPrice > unitPrice`). Asserts snapshot archive banner ("Bản chụp sản phẩm tại thời điểm đặt hàng"), order code link to `/don-hang/:orderId`, version badge, gallery thumbnail switching, original price & discount badge, description & specs list, and **"Xem trực tiếp"** link with `href="/san-pham/dt-1"`.
  - `rendersLegacyFallbackWhenProductSnapshotIsMissing`: mocks `getOrder` with `productSnapshot: undefined`. Asserts basic info (name, variant, price, image) renders, legacy notice is shown, and **"Xem trực tiếp"** link points to `/san-pham/:productId`.
  - `showsNotFoundStateWhenItemIdDoesNotMatchAnyOrderItem`: mocks `getOrder` with valid order but unknown `:itemId`; asserts friendly not-found message and back link to `/don-hang/:orderId`.
  - `handlesBrokenImageAndVideoGracefully`: simulates `error` event on `<img>` and `<video>`; asserts fallback renders without crashing.
- Update `ecommerce-fe/src/pages/order-detail-page.test.tsx`:
  - Assert clicking/inspecting the product title links to `/don-hang/:orderId/san-pham/:itemId` (or `skuId` fallback), and a **"Xem trực tiếp"** link points to `/san-pham/:productId`.

- [ ] **Step 2: Run focused Vitest tests to verify they fail**

Run: `npm --prefix ecommerce-fe run test -- src/pages/order-product-snapshot-page.test.tsx src/pages/order-detail-page.test.tsx`
Expected: FAIL (missing page/route/links).

- [ ] **Step 3: Implement types, API, helper, route, `OrderProductSnapshotPage`, and `OrderDetailPage` updates**

- Update `ecommerce-fe/src/lib/types.ts` and `ecommerce-fe/src/lib/api.ts` (`q` param trimmed & sent when non-empty).
- Create `ecommerce-fe/src/lib/order-snapshot.ts` exporting `buildOrderItemSnapshotPath`, `findOrderItemByKey`, and `formatOrderDateTime`.
- Create `ecommerce-fe/src/pages/order-product-snapshot-page.tsx` implementing Spec §5.5 (2-column product-detail-style layout, snapshot archive banner with order code/date/version + **"Xem trực tiếp"** button, interactive gallery with `onError` image/video fallbacks, price + originalPrice/discount, purchased variant/SKU/quantity summary, shortDescription, specs/details, full description, legacy fallback notice, and clean error/not-found states). Include stable `data-testid` attributes (`snapshot-banner`, `snapshot-live-link`, `snapshot-gallery-main`, `snapshot-legacy-notice`) for E2E.
- Update `ecommerce-fe/src/App.tsx` to register `/don-hang/:orderId/san-pham/:itemId` inside `<RequireAuth>`.
- Update `ecommerce-fe/src/pages/order-detail-page.tsx` so item thumbnail and title link to `buildOrderItemSnapshotPath(order.orderId, item)`, and render a secondary **"Xem trực tiếp"** link to `/san-pham/${item.productId}` alongside each item.

- [ ] **Step 4: Run focused Vitest tests to verify they pass**

Run: `npm --prefix ecommerce-fe run test -- src/pages/order-product-snapshot-page.test.tsx src/pages/order-detail-page.test.tsx`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add ecommerce-fe/src/lib/types.ts ecommerce-fe/src/lib/api.ts ecommerce-fe/src/lib/order-snapshot.ts ecommerce-fe/src/App.tsx ecommerce-fe/src/pages/order-product-snapshot-page.tsx ecommerce-fe/src/pages/order-product-snapshot-page.test.tsx ecommerce-fe/src/pages/order-detail-page.tsx ecommerce-fe/src/pages/order-detail-page.test.tsx
git commit -m "feat(ecommerce-fe): add product snapshot page and link order detail items"
```

---

### Task 7: Upgrade `OrdersPage` ("Đơn mua của tôi") with Search, Tab Counts & Clickable Snapshot Items

**Surface:** `ecommerce-fe` | **Gate:** `make verify SERVICE=ecommerce-fe`

**Files:**
- Modify: `ecommerce-fe/src/pages/orders-page.tsx`
- Modify: `ecommerce-fe/src/pages/orders-page.test.tsx`

**Interfaces:**
- Consumes: `listOrders` with `q` and `statusCounts`, `buildOrderItemSnapshotPath`, and `formatOrderDateTime` from Task 6.
- Produces: Upgraded `/don-hang` UI with search bar (300ms debounce + Enter + clear), count badge on every status tab (including "Tất cả"), clickable item rows navigating to product snapshot, refreshed counts after cancellation, and contextual empty states.

- [ ] **Step 1: Write failing Vitest tests in `ecommerce-fe/src/pages/orders-page.test.tsx`**

Keep existing coverage updated and add tests:
- `displaysStatusCountBadgesIncludingAllTab`: mocks `listOrders` returning `statusCounts: { PENDING_PAYMENT: 1, CONFIRMED: 2, DELIVERED: 3, CANCELLED: 1 }`. Asserts tab "Tất cả" shows `7`, "Chờ thanh toán" shows `1`, "Đã xác nhận" shows `2`, "Đã giao" shows `3`, "Đang giao" shows `0`.
- `searchesOrdersByProductNameAndClearsSearch`: types `"Nova X15"` into search input, asserts `listOrders` is called with `{ page: 1, pageSize: 10, q: "Nova X15" }`; clicking clear button resets `q` and reloads.
- `linksEachOrderItemToProductSnapshotPage`: asserts clicking/inspecting the item row link points to `/don-hang/ord-pending-1/san-pham/<itemId-or-skuId>`.
- `reloadsOrdersAndCountsAfterCancellingOrder`: after clicking "Hủy đơn", asserts `cancelOrder` is called and `listOrders` is called again to refresh list & `statusCounts`.
- `rendersContextualEmptyStatesForSearchAndStatusFilter`: asserts distinct empty copy and reset button ("Xóa tìm kiếm" when search active; "Xem tất cả đơn hàng" when status filter active).

- [ ] **Step 2: Run focused Vitest test to verify it fails**

Run: `npm --prefix ecommerce-fe run test -- src/pages/orders-page.test.tsx`
Expected: FAIL.

- [ ] **Step 3: Upgrade `ecommerce-fe/src/pages/orders-page.tsx`**

Implement Spec §5.5 using TechShop's design tokens (`--surface-warm`, `--primary`, `--commerce`, `Lora` + `Be Vietnam Pro`):
- Unified Command Bar: search input (`data-testid="orders-search-input"`, clear button `data-testid="orders-search-clear"`) + horizontal scrollable status tabs (`data-testid="orders-tab-<status|ALL>"`) displaying each tab's label and count pill.
- Redesigned Order Cards: 3-tier hierarchy (header with order code, formatted timestamp, payment method, shipping carrier/tracking pill, status badge; clickable item rows linking to `buildOrderItemSnapshotPath(order.orderId, item)` with subtle "Xem bản chụp" cue and unit price × qty; footer with item count, total amount, and prioritized action buttons).
- Reload current list after successful `cancelOrder` so filtered view and `statusCounts` stay synchronized.
- Distinct empty states for search-no-match, status-no-match, and no-orders-yet.

- [ ] **Step 4: Run `ecommerce-fe` surface verification gate**

Run: `make verify SERVICE=ecommerce-fe`
Expected: Exit 0 (Vitest, ESLint, TypeScript build, boundary check all pass).

- [ ] **Step 5: Commit**

```bash
git add ecommerce-fe/src/pages/orders-page.tsx ecommerce-fe/src/pages/orders-page.test.tsx
git commit -m "feat(ecommerce-fe): upgrade orders page with search, tab counts, and snapshot navigation"
```

---

### Task 8: Add Mode 2 Shape-Locked Playwright E2E Spec & Visual Evidence Report

**Surface:** `e2e` | **Gate:** `make verify SERVICE=e2e`

**Files:**
- Create: `e2e/tests/mode2/storefront-orders-snapshot.spec.ts`
- Create: `e2e/reports/order-history-snapshot/report.md` (with desktop `1440x900` screenshots in `e2e/reports/order-history-snapshot/imgs/`)

**Interfaces:**
- Consumes: `contracts/http-snapshots/identity-auth.json`, `contracts/http-snapshots/bff-storefront.json`, `contracts/http-snapshots/bff-orders.json` via `loadContractSnapshots` & `mountContractRoutes`.

- [ ] **Step 1: Write Mode 2 Playwright spec `e2e/tests/mode2/storefront-orders-snapshot.spec.ts`**

Using `mountContractRoutes` (zero direct `page.route` on `/api/v1/**`, `HttpOnly` refresh cookie auth bootstrap, `assertNoTokenInWebStorage`) at desktop `1440x900`:
1. Open `/don-hang`, verify upgraded order list, tab counts (`Tất cả`, `Đã giao`, `Đã hủy`, ...), capture `01-orders-initial-desktop.png` (`fullPage: true`).
2. Search by product name (`"Nova X15"`), verify `GET /api/v1/orders?q=Nova+X15` filtering and updated tab counts, capture `02-orders-search-desktop.png`.
3. Search non-matching query to verify contextual empty state + click "Xóa tìm kiếm".
4. Click product item to navigate to `/don-hang/:orderId/san-pham/:itemId`, verify snapshot archive banner, gallery thumbnail interaction, description, specs, originalPrice discount, capture `03-product-snapshot-desktop.png` (`fullPage: true`).
5. Reload `/don-hang/:orderId/san-pham/:itemId` to prove cookie-session restore + URL persistence.
6. Click **"Xem trực tiếp"**, verify navigation to `/san-pham/:productId` and live product page loads, capture `04-live-product-redirect-desktop.png`.

- [ ] **Step 2: Run Mode 2 E2E spec (with repeat stability check) and `make verify SERVICE=e2e`**

Run:
```powershell
npm --prefix e2e exec -- playwright test tests/mode2/storefront-orders-snapshot.spec.ts --repeat-each=3
make verify SERVICE=e2e
```
Expected: Exit 0 (all runs pass, zero flakiness).

- [ ] **Step 3: Write visual evidence report `e2e/reports/order-history-snapshot/report.md`**

Follow `e2e-testing` §7: include execution mode, surface, commands + exit codes, Contract Shape Verification Matrix, embedded sequential screenshots (`./imgs/01-...png` .. `./imgs/04-...png`), and scope limits.

- [ ] **Step 4: Commit**

```bash
git add e2e/tests/mode2/storefront-orders-snapshot.spec.ts e2e/reports/order-history-snapshot/
git commit -m "test(e2e): add Mode 2 shape-locked E2E for order history search, counts, and product snapshot"
```

---

## Final Whole-Branch Verification & Review (per `fullstack-feature`)

After Task 8 completes:
1. Run `make verify SERVICE=<surface>` on final branch state for every touched surface (`contracts`, `catalog-service`, `order-service`, `bff-service`, `ecommerce-fe`, `e2e`).
2. Dispatch two independent read-only reviewer subagents in parallel using `.agents/skills/fullstack-feature/references/review-prompts.md`:
   - Reviewer 1: `reviewing-code`
   - Reviewer 2: `reviewing-service-boundaries` (required because contracts, multiple services, persistence, and BFF mapping changed)
3. Resolve any `blocking` / `major` findings, re-verify affected gates, and report full evidence.
