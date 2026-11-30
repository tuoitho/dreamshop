# Catalog DB & Vòng Đời Media (`product_media_assets`) — Tài Liệu Kỹ Thuật

Tài liệu này tổng hợp cấu trúc cơ sở dữ liệu `catalog_db` của `catalog-service`, cơ chế quản lý vòng đời file media trên MinIO qua Presigned PUT URL ([ADR-012](adr/012-minio-presigned-product-media-uploads.md)), cách phối hợp khóa đồng thời (`FOR UPDATE` / `FOR UPDATE SKIP LOCKED`), cơ chế lease `sweep_locked_until`, và các edge case vận hành cần lưu ý.

---

## 1. Tổng quan các bảng trong `catalog_db`

Schema của `catalog_db` được quản lý bằng embedded SQL migrations tại `services/catalog-service/internal/store/migrations/` (`000001`–`000012`) và trình chạy `services/catalog-service/internal/store/migrate.go`. Tổng cộng có **12 bảng** chia thành 4 nhóm:

### Nhóm 1: Danh mục & Sản phẩm

| Bảng | Công dụng chính | Ghi chú thiết kế |
| --- | --- | --- |
| `categories` | Lưu danh mục sản phẩm (`id`, `name`, `emoji`, `description`, `sort_order`, `is_active`). | `products.category_id` tham chiếu `ON DELETE RESTRICT` nên không thể xóa danh mục đang có sản phẩm (kể cả sản phẩm đã soft-delete). |
| `products` | Bảng gốc sản phẩm (`id` dạng slug, tên, mô tả, thương hiệu, `category_id`, khoảng giá `price_amount_minor` / `original_price_amount_minor` / `max_price_amount_minor`, cờ `is_new` / `featured` / `badge`). | Lưu sẵn `rating`, `review_count`, `sold_count` (denormalized để lọc/sắp xếp nhanh); có `version` tăng dần mỗi lần cập nhật và `deleted_at` cho soft delete. |
| `product_variants` | Các biến thể / SKU của sản phẩm (`sku_id` làm khóa chính, `product_id`, `label`, giá bán/giá gốc riêng từng SKU, `image_url`, `position`). | `image_url` (nếu có) phải thuộc danh sách `product_images` của sản phẩm. |
| `product_images` | Danh sách URL ảnh sản phẩm theo thứ tự `position` (`PK (product_id, position)`). | Tách riêng khỏi video để storefront và `cart-service` truy vấn thumbnail nhanh. |
| `product_videos` | Danh sách URL video sản phẩm theo thứ tự `position` (`PK (product_id, position)`). | Dùng cho trang chi tiết sản phẩm. |
| `product_details` | Các dòng thông số / điểm nổi bật của sản phẩm theo thứ tự `position`. | Bảng con 1–N dạng danh sách chuỗi có thứ tự. |

### Nhóm 2: Quản lý vòng đời Media trên MinIO

| Bảng | Công dụng chính | Ghi chú thiết kế |
| --- | --- | --- |
| `product_media_assets` | Theo dõi metadata, quyền sở hữu và vòng đời `PENDING` / `ATTACHED` / `ORPHANED` cho mọi object upload lên MinIO bucket `product-media`. | Dùng chung cho cả media sản phẩm (`product_id`, prefix `products/...`) và ảnh đánh giá (`review_id`, prefix `reviews/...`). Có cột `sweep_locked_until` làm lease cho worker dọn rác. |

### Nhóm 3: Đánh giá sản phẩm (Verified Purchase Reviews)

| Bảng | Công dụng chính | Ghi chú thiết kế |
| --- | --- | --- |
| `review_eligibilities` | Ghi nhận quyền được đánh giá cho từng cặp `(order_id, product_id)` khi `catalog-service` nhận sự kiện RabbitMQ `order.delivered` (`OrderDelivered`). | Cột `review_consumed` đánh dấu lượt đánh giá của đơn hàng đã được sử dụng (kể cả khi khách xóa review sau này vẫn không thể tạo lại vô hạn). |
| `product_reviews` | Lưu đánh giá (`rating` 1–5, `comment`, `verified_purchase`, `edit_count` tối đa 1 lần sửa), kiểm duyệt ẩn/hiện (`hidden`, `hidden_reason`, `hidden_by`, `hidden_at`) và phản hồi cửa hàng (`admin_reply`, `admin_reply_by`, `admin_replied_at`). | Ràng buộc `UNIQUE (user_id, order_id, product_id)`. |
| `product_review_images` | Danh sách URL ảnh khách hàng đính kèm theo từng review (`PK (review_id, position)`). | Xóa cascade theo `product_reviews`. |

### Nhóm 4: Hạ tầng & Kỹ thuật

| Bảng | Công dụng chính | Ghi chú thiết kế |
| --- | --- | --- |
| `processed_events` | Lưu `event_id` các sự kiện RabbitMQ (`OrderDelivered`) đã xử lý. | Đảm bảo idempotency, tránh cộng trùng `products.sold_count` khi RabbitMQ gửi lại message. |
| `schema_migrations` | Ghi nhận phiên bản các file migration SQL đã áp dụng. | Khởi tạo tự động bởi `store.Migrate`. |

---

## 2. `product_media_assets` và bài toán file mồ côi

### Tại sao cần `product_media_assets` dù đã có `product_images`, `product_videos`, `product_review_images`?

Trình duyệt **không gửi file nhị phân qua Kong → BFF → gRPC** mà xin **Presigned PUT URL** rồi tải trực tiếp lên MinIO ([ADR-012](adr/012-minio-presigned-product-media-uploads.md)). Mô hình upload trực tiếp này tạo ra bài toán **object mồ côi (orphan objects)**:

- Người dùng tải ảnh/video lên MinIO xong nhưng đóng tab, không bấm lưu sản phẩm/review.
- Admin chỉnh sửa sản phẩm hoặc khách hàng sửa/xóa review làm gỡ bỏ các URL ảnh cũ.

`product_images`, `product_videos`, `product_review_images` chỉ lưu danh sách URL đang hiển thị để phục vụ truy vấn đọc nhanh. `product_media_assets` là sổ cái vòng đời giúp:

1. Ghi nhận mọi file ngay từ lúc cấp Presigned PUT URL (`PENDING`).
2. Xác thực quyền sở hữu và tính hợp lệ khi gắn vào sản phẩm hoặc review (`ATTACHED`).
3. Đánh dấu file bị gỡ bỏ với thời gian ân hạn (`ORPHANED`, mặc định 24 giờ).
4. Cho phép worker nền (`Sweeper`) xóa object quá hạn trên MinIO **ngoài DB transaction**.

### Sơ đồ trạng thái vòng đời media

```mermaid
stateDiagram-v2
    [*] --> PENDING: CreateProductMediaUpload / CreateReviewMediaUpload\n(expires_at = now + 24h)

    PENDING --> ATTACHED: Lưu sản phẩm hoặc review\n(product_id / review_id != NULL, expires_at = NULL)
    PENDING --> Deleted: Quá expires_at -> Sweeper xóa trên MinIO & DB

    ATTACHED --> ATTACHED: SoftDeleteProduct / RestoreProduct\n(giữ nguyên ATTACHED để khôi phục)
    ATTACHED --> ORPHANED: UpdateProduct / UpdateReview gỡ URL\nhoặc DeleteReview\n(product_id/review_id = NULL, expires_at = now + 24h)

    ORPHANED --> ATTACHED: Gắn lại trước khi hết hạn\n(chưa quá expires_at & chưa bị Sweeper lock)
    ORPHANED --> Deleted: Quá expires_at -> Sweeper xóa trên MinIO & DB

    Deleted --> [*]
```

### Các cột quan trọng của `product_media_assets`

- `id` (`uuid`), `bucket`, `object_key` (`UNIQUE`), `public_url` (`UNIQUE`): định danh duy nhất object trên MinIO.
  - Sản phẩm dùng prefix `products/YYYY/MM/<uuid>.<ext>`.
  - Đánh giá dùng prefix `reviews/YYYY/MM/<uuid>.<ext>`.
- `status`: chỉ nhận 1 trong 3 giá trị `PENDING`, `ATTACHED`, `ORPHANED`.
- `uploaded_by`: `user_id` của người xin presigned URL. Luồng review kiểm tra cột này để chặn user B lấy URL ảnh `PENDING`/`ORPHANED` do user A upload.
- `product_id` / `review_id`: khóa ngoại (`ON DELETE SET NULL`) chỉ ra tài nguyên hiện đang sở hữu file.
- `expires_at`: mốc hết hạn cho các dòng `PENDING`/`ORPHANED`. Khi `ATTACHED`, cột này bằng `NULL`.
- `sweep_locked_until`: mốc khóa mềm (lease) để Sweeper giữ chỗ trong lúc gọi `RemoveObject` sang MinIO ngoài transaction.

Partial index phục vụ quét rác nhanh:

```sql
CREATE INDEX product_media_assets_sweep_idx
    ON product_media_assets (expires_at)
    WHERE status IN ('PENDING', 'ORPHANED');
```

---

## 3. Cơ chế Reconciliation trong transaction ghi

### Phân biệt 2 nghĩa của "Reconcile"

Trong hệ thống phân tán và cơ sở dữ liệu, thuật ngữ **reconcile** (đối soát) thường xuất hiện theo 2 cách:

1. **Đối soát hậu kiểm (Periodic / Background Reconciliation):** Job chạy định kỳ hoặc migration chạy một lần để so sánh 2 nguồn dữ liệu và sửa phần lệch. Ví dụ trong `catalog_db` là migration `000009_reconcile_product_metrics.up.sql` tính lại `products.rating`, `review_count`, `sold_count` từ `product_reviews` và `review_eligibilities`.
2. **Đối soát trạng thái ngay lúc ghi (Declarative State Reconciliation):** So sánh tập tài nguyên đang gắn trong DB với tập tài nguyên đích (desired state) vừa nhận, rồi đồng bộ phần chênh lệch ngay trong transaction. Đây là vai trò của `reconcileMediaAssets` (sản phẩm) và `reconcileReviewMediaAssets` (đánh giá):
   - Tập cũ đang `ATTACHED`: `[A, B]`.
   - Tập mới gửi lên: `[B, C]`.
   - Kết quả đối soát: `A` chuyển sang `ORPHANED` (đặt `expires_at = +24h`), `B` giữ `ATTACHED`, `C` chuyển từ `PENDING` sang `ATTACHED` (`expires_at = NULL`).

Tác vụ chạy nền quét và xóa rác trên MinIO được đặt tên riêng là **Sweeper** (`media.Sweeper` / `Store.SweepExpiredMedia`) để tách bạch trách nhiệm.

### Tại sao không bỏ `reconcileMediaAssets` để chỉ quét hậu kiểm (Mark-and-Sweep)?

Có 3 lý do kỹ thuật chính:

1. **Bản chất row lock của PostgreSQL (điểm khóa chung):**
   - Row lock (`FOR UPDATE`) chỉ ngăn được 2 transaction đi xuyên qua nhau khi **cả 2 cùng khóa trên cùng một dòng**.
   - Nếu bỏ `reconcileMediaAssets` (luồng `CreateProduct` chỉ `INSERT INTO product_images` mà không chạm `product_media_assets`):
     1. Sweeper khóa dòng `A.jpg` trên `product_media_assets` rồi kiểm tra `NOT EXISTS (SELECT 1 FROM product_images WHERE url = 'A.jpg')` → thấy chưa tồn tại → quyết định xóa.
     2. Cùng lúc đó, `CreateProduct` thực hiện `INSERT INTO product_images (..., 'A.jpg')` → không hề bị chặn bởi lock bên `product_media_assets` → commit thành công.
     3. Sweeper gọi `RemoveObject(A.jpg)` lên MinIO → sản phẩm vừa tạo bị vỡ ảnh (`404`).
   - Đặt Foreign Key cứng từ `product_images(url)` sang `product_media_assets(public_url)` không phù hợp vì sản phẩm vẫn có thể chứa URL ảnh ngoài hoặc dữ liệu seed không lưu trên MinIO.
   - Do đó, luồng ghi bắt buộc vẫn phải `SELECT ... FROM product_media_assets WHERE public_url = ANY($1) FOR UPDATE` để gặp Sweeper ở cùng một điểm khóa. Khi đã khóa dòng đó rồi, cập nhật luôn `status = 'ATTACHED'` ngay trong transaction là phương án gọn và nhất quán nhất.

2. **Hiệu năng quét của Sweeper:**
   - Nhờ cột `status` luôn được đồng bộ sẵn, Sweeper chỉ quét tập rất nhỏ qua partial index `WHERE status IN ('PENDING', 'ORPHANED')`, không cần `NOT EXISTS` / `LEFT JOIN` quét ngược qua toàn bộ `product_images`, `product_videos`, `product_review_images`.

3. **Chặn sớm lỗi nghiệp vụ và bảo mật ngay lúc ghi:**
   - Từ chối ngay nếu URL đang gắn vào sản phẩm/review khác (`ErrMediaAlreadyAttached`).
   - Từ chối ngay ở luồng review nếu file không có prefix `reviews/` hoặc không do chính `user_id` đó upload.
   - Từ chối ngay nếu file đã hết hạn hoặc đang bị Sweeper giữ để xóa (`ErrMediaExpired`).

### Tại sao đã `SELECT ... FOR UPDATE` rồi vẫn cập nhật `status = ATTACHED / ORPHANED`?

`reconcileMediaAssets` thực hiện `SELECT ... FROM product_media_assets ... FOR UPDATE` để gặp Sweeper ở cùng một điểm khóa. Nếu chỉ dừng ở bước khóa (không cập nhật cột `status = ATTACHED / ORPHANED`) và để Sweeper tự kiểm tra `NOT EXISTS` trên 3 bảng `product_images`, `product_videos`, `product_review_images`, hệ thống sẽ gặp 4 nhược điểm:

1. **Mất grace period 24h khi gỡ ảnh cũ (`ORPHANED`):**
   - Giả sử ảnh `A.jpg` được upload từ 6 tháng trước (`created_at` đã quá 24h). Khi admin sửa sản phẩm và gỡ `A.jpg`, nếu không có trạng thái `ORPHANED` kèm `expires_at = now() + 24h`, Sweeper thấy `A.jpg` không còn trong `product_images` và tuổi file đã quá 24h nên sẽ **xóa ngay lập tức**, làm mất cửa sổ ân hạn 24h cho cache CDN/trình duyệt hoặc trường hợp đổi ý gắn lại.
2. **Sweeper phải quét toàn bộ lịch sử media thay vì chỉ quét rác:**
   - Nếu không có `status`, khi `product_media_assets` có 100.000 ảnh đang bán, mỗi chu kỳ Sweeper đều phải duyệt qua toàn bộ 100.000 dòng và chạy `NOT EXISTS` đối chiếu với cả 3 bảng (`product_images`, `product_videos`, `product_review_images`), đồng thời phải đánh thêm index trên cột `url` cho cả 3 bảng đó.
   - Nhờ cập nhật `status`, Sweeper chỉ đọc partial index `WHERE status IN ('PENDING', 'ORPHANED')`, bỏ qua 99% ảnh đang `ATTACHED` và chỉ xử lý đúng tập rác nhỏ.
3. **Kiểm tra chống gắn chéo trong 1 query duy nhất:**
   - Khi `product_media_assets` lưu sẵn `status`, `product_id`, `review_id`, chỉ cần 1 câu `SELECT ... FOR UPDATE` là biết ngay URL có đang thuộc sản phẩm hay review khác không; nếu bỏ các cột này, luồng lưu sản phẩm phải query kiểm tra chéo trên cả 3 bảng ảnh/video khác.
4. **Chi phí cập nhật gần như bằng 0:**
   - Một khi `CreateProduct` / `UpdateProduct` đã tốn một lượt khóa dòng trên `product_media_assets` (`FOR UPDATE`), việc chạy thêm `UPDATE status = 'ATTACHED'` ngay trên dòng đang giữ lock không tạo thêm chi phí đáng kể nhưng giải quyết trọn vẹn cả 3 vấn đề trên.

---

## 4. Cơ chế Lease (`sweep_locked_until`) và phối hợp đồng thời với Sweeper

### Tại sao không gọi `RemoveObject` bên trong DB transaction?

Gọi mạng sang MinIO có thể mất hàng trăm mili-giây đến 10 giây timeout. Nếu giữ PostgreSQL transaction mở trong lúc gọi S3:
- Chiếm dụng connection pool kéo dài.
- Giữ row lock lâu, tăng nguy cơ nghẽn hoặc deadlock.
- Không thể rollback thao tác xóa trên MinIO nếu DB commit lỗi.

### Luồng 2 pha của `SweepExpiredMedia`

**Pha 1 — Claim trong 1 transaction ngắn rồi commit ngay:**

```sql
WITH candidates AS (
    SELECT id
    FROM product_media_assets
    WHERE status IN ('PENDING', 'ORPHANED')
      AND expires_at <= now()
      AND (sweep_locked_until IS NULL OR sweep_locked_until <= now())
    ORDER BY expires_at ASC
    LIMIT $1
    FOR UPDATE SKIP LOCKED
)
UPDATE product_media_assets m
SET sweep_locked_until = now() + interval '2 minutes'
FROM candidates c
WHERE m.id = c.id
RETURNING m.id::text, m.object_key;
```

- `FOR UPDATE SKIP LOCKED`: cho phép nhiều replica `catalog-service` chạy Sweeper song song mà không tranh chấp cùng một dòng, đồng thời bỏ qua các dòng đang bị transaction lưu sản phẩm/review giữ `FOR UPDATE`.
- `sweep_locked_until = now() + interval '2 minutes'`: tạo một **lease (khóa mềm có hạn 2 phút)** trước khi đóng DB transaction.

**Pha 2 — Gọi MinIO ngoài DB transaction:**

Với từng dòng đã claim:
- **Gọi `RemoveObject(ctx, objectKey)` thành công** (HTTP `200`, `204`, hoặc `404` — idempotent):
  ```sql
  DELETE FROM product_media_assets
  WHERE id = $1 AND status IN ('PENDING', 'ORPHANED');
  ```
- **Gọi `RemoveObject` thất bại** (MinIO tạm lỗi mạng/timeout):
  ```sql
  UPDATE product_media_assets
  SET sweep_locked_until = NULL
  WHERE id = $1 AND status IN ('PENDING', 'ORPHANED');
  ```
  Việc đặt lại `sweep_locked_until = NULL` giúp **nhả khóa sớm** thay vì giữ dòng đó bị khóa vô ích cho đến hết 2 phút, để chu kỳ quét kế tiếp hoặc worker khác có thể retry ngay.

### Chống race condition giữa Lưu sản phẩm/review và Sweeper

Trong `reconcileMediaAssets` và `reconcileReviewMediaAssets`, trước khi cập nhật sang `ATTACHED`, transaction khóa dòng bằng `FOR UPDATE` và đánh giá `is_expired`:

```sql
((status IN ('PENDING', 'ORPHANED')) AND (
    (expires_at IS NOT NULL AND expires_at <= now())
    OR (sweep_locked_until IS NOT NULL AND sweep_locked_until > now())
)) AS is_expired
```

```mermaid
sequenceDiagram
    participant API as Create/Update Product
    participant DB as PostgreSQL (product_media_assets)
    participant SW as Sweeper Worker
    participant S3 as MinIO

    Note over API,S3: Kịch bản A: Lưu sản phẩm vào trước khi hết hạn
    API->>DB: BEGIN; SELECT ... FOR UPDATE (giữ lock)
    SW->>DB: SELECT ... FOR UPDATE SKIP LOCKED (bỏ qua dòng đang bị lock)
    API->>DB: UPDATE status='ATTACHED', expires_at=NULL; COMMIT
    SW->>DB: Lượt sau thấy status='ATTACHED' -> không bao giờ xóa

    Note over API,S3: Kịch bản B: Quá hạn và Sweeper claim trước
    SW->>DB: BEGIN; Claim + SET sweep_locked_until = now()+2m; COMMIT
    API->>DB: BEGIN; SELECT ... FOR UPDATE -> thấy is_expired = true
    API-->>API: Trả lỗi ErrMediaExpired & ROLLBACK
    SW->>S3: DELETE object (RemoveObject)
    SW->>DB: DELETE FROM product_media_assets WHERE id=$1 AND status IN ('PENDING','ORPHANED')
```

Nhờ cơ chế này chỉ có 2 kết cục sạch:
1. Gắn `ATTACHED` thành công trước khi bị xóa → Sweeper bỏ qua vĩnh viễn (cho tới khi ảnh bị gỡ ra thành `ORPHANED`).
2. Quá hạn hoặc Sweeper đã claim → API lưu sản phẩm/review bị từ chối với `ErrMediaExpired` và yêu cầu upload lại, không bao giờ sinh ra sản phẩm trỏ vào ảnh đã bị xóa.

---

## 5. Phân tích chịu lỗi (Crash Safety) và Edge Cases

### Các kịch bản sập server giữa chừng (đã tự hồi phục)

| Điểm sập | Trạng thái để lại | Cách tự hồi phục |
| --- | --- | --- |
| Sập sau Pha 1 (đã set `sweep_locked_until = +2m`), trước khi gọi MinIO | Object còn trên MinIO, dòng DB bị khóa tối đa 2 phút. | Hết 2 phút lease tự hết hạn (`sweep_locked_until <= now()`), Sweeper lượt sau lấy lại xóa bình thường. |
| Sập sau khi `RemoveObject` thành công, trước khi `DELETE` DB | Object đã xóa trên MinIO, dòng DB còn lại và bị khóa 2 phút. | Hết 2 phút, Sweeper gọi lại `RemoveObject` → nhận `404` (được coi là thành công) → chạy `DELETE` dòng DB. |
| Sập khi `RemoveObject` lỗi, chưa kịp chạy `SET sweep_locked_until = NULL` | Không nhả khóa sớm được. | Chỉ chờ tối đa 2 phút hết lease rồi tự retry. |

### Các edge case thực tế cần lưu ý trong code hiện tại

1. **Thời lượng 1 batch có thể vượt quá lease 2 phút khi MinIO chậm:**
   - `batchSize = 50` và mỗi call `RemoveObject` có HTTP timeout `10s`, chạy tuần tự (worst-case lên tới `500s > 120s`).
   - Nếu MinIO phản hồi rất chậm, các phần tử cuối batch có thể hết hạn lease 2 phút trước khi tới lượt xóa, khiến một replica khác claim trùng và gửi `RemoveObject` hai lần. Không gây hỏng dữ liệu (vì `RemoveObject` idempotent và `reconcileMediaAssets` vẫn chặn theo `expires_at <= now()`), chỉ tốn trùng request.

2. **Graceful shutdown (`SIGTERM`) làm câu `UPDATE` nhả `sweep_locked_until = NULL` bị cancel:**
   - `sweeper.Start(ctx)` dùng chung `ctx` của signal shutdown. Khi nhận `SIGTERM`, `ctx` bị hủy ngay nên cả `RemoveObject` lẫn câu `UPDATE ... SET sweep_locked_until = NULL` (dùng lại đúng `ctx` đó) đều trả `context.Canceled`. Hệ quả nhẹ: các dòng đang xử lý dở sẽ chờ hết 2 phút lease mới được quét lại khi service khởi động.

3. **Ràng buộc cấu hình `MEDIA_ORPHAN_GRACE > MEDIA_PRESIGN_TTL`:**
   - Mặc định `MEDIA_PRESIGN_TTL = 5m` và `MEDIA_ORPHAN_GRACE = 24h` nên an toàn.
   - Nếu cấu hình sai để `MEDIA_ORPHAN_GRACE <= MEDIA_PRESIGN_TTL`, Sweeper có thể xóa dòng `PENDING` trước khi trình duyệt kịp hoàn tất `PUT` lên MinIO, để lại object mồ côi không có bản ghi metadata quản lý.

4. **Lệch đồng hồ (clock skew) giữa Go app và PostgreSQL ở luồng sản phẩm:**
   - Luồng sản phẩm tính `expires_at` bằng `time.Now().UTC()` phía Go (`grpc/admin.go`, `store/admin.go`), trong khi Sweeper so sánh bằng `now()` của PostgreSQL (luồng review ở `store/reviews.go` đã dùng `now() + ($2 * interval '1 second')` của DB). Với grace 24 giờ và NTP đồng bộ thì ảnh hưởng không đáng kể, nhưng cần chú ý nếu viết test với grace rất ngắn trên môi trường Docker/WSL2 bị lệch giờ.

5. **Lỗi `DELETE` DB sau khi đã xóa MinIO bị bỏ qua:**
   - Trong `SweepExpiredMedia`, nếu `RemoveObject` thành công nhưng lệnh `DELETE` gặp lỗi DB thoáng qua, lỗi không được log. Lượt quét sau khi hết lease 2 phút sẽ tự xử lý lại nhờ `RemoveObject` idempotent với `404`.

---

## 6. So sánh: App Sweeper vs MinIO Bucket Lifecycle (`temp` bucket/prefix)

MinIO và AWS S3 hỗ trợ **Bucket Lifecycle Rule (ILM Expiration)** cho phép tự động xóa object sau `N` ngày theo bucket riêng (vd `temp-media`), prefix (vd `tmp/`), hoặc object tag.

Mô hình dùng `tmp/` + MinIO Lifecycle hoạt động theo luồng:
1. Trình duyệt upload vào `tmp/<userId>/<uuid>.jpg` (có rule tự xóa sau 1 ngày).
2. Khi người dùng bấm **Lưu**, backend gọi S3 `CopyObject` sang thư mục vĩnh viễn (`products/...` hoặc `avatars/...`) rồi lưu URL mới vào DB.
3. Nếu người dùng bỏ ngang không lưu, MinIO tự xóa object trong `tmp/` mà app không cần worker dọn file `PENDING`.

### Tại sao `catalog-service` quản lý vòng đời ở App thay vì dùng `tmp/` + MinIO Lifecycle?

1. **Không giải quyết gọn trạng thái `ORPHANED`:**
   - Ảnh đang hiển thị nằm ở thư mục vĩnh viễn (`products/...`), không có rule tự xóa. Khi admin chỉnh sửa sản phẩm gỡ bớt ảnh cũ hoặc khách hàng xóa review, MinIO không tự biết để dọn. Nếu đẩy sang MinIO Lifecycle, app vẫn phải gọi `PutObjectTagging` hoặc move ngược về `tmp/` trong luồng cập nhật — phát sinh dual-write giữa DB và S3.
2. **Tránh `CopyObject` đồng bộ lúc bấm Lưu (đặc biệt với video 30MB):**
   - Một sản phẩm có thể gồm tối đa 10 ảnh và 3 video (mỗi video tới 30MB). Gọi `CopyObject` đồng bộ cho từng file lúc submit làm API lưu sản phẩm chậm, dễ timeout và khó xử lý lỗi một phần.
   - Với thiết kế hiện tại ([ADR-012](adr/012-minio-presigned-product-media-uploads.md)), trình duyệt upload thẳng vào `products/...` một lần duy nhất; thao tác lưu sản phẩm là một PostgreSQL transaction thuần, không gọi mạng sang MinIO.
3. **Giữ URL cố định từ lúc upload đến lúc lưu:**
   - Mô hình `tmp/` khiến URL preview khác URL chính thức sau khi copy, buộc frontend phải đồng bộ lại URL sau khi submit.
4. **Độ mịn thời gian và khả năng kiểm thử:**
   - S3/MinIO Lifecycle Expiration chuẩn tính theo đơn vị ngày (`Days >= 1`) và chạy theo lịch nội bộ của MinIO (thường theo mốc 00:00 UTC), khó kiểm soát chính xác grace period hoặc viết integration test tự động chạy trong vài giây như App Sweeper.

### Ví dụ thực tế: Bài toán Avatar dùng `tmp/` + MinIO Lifecycle có còn lỗ hổng không?

Với luồng avatar điển hình (`tmp/<userId>/<uuid>.jpg` → `CopyObject` sang `avatars/<userId>/<uuid>.jpg` → `UPDATE users` → xóa avatar cũ), nếu bỏ hẳn bảng tracking và worker dọn rác vẫn tồn tại các lỗ hổng dual-write:

1. **Rác vĩnh viễn khi `CopyObject` thành công nhưng DB lỗi/sập:** file mới đã nằm trong `avatars/` (không có Lifecycle xóa) nhưng DB chưa kịp cập nhật `avatar_url`.
2. **Rác avatar cũ khi đổi avatar nhiều lần:** `UPDATE users` thành công nhưng `DeleteObject(old_avatar)` gặp lỗi mạng hoặc server sập trước khi chạy, không có cơ chế retry xóa.
3. **Yêu cầu kiểm tra sở hữu theo path:** vì không có bảng tracking lưu `uploaded_by`, bắt buộc phải nhúng `userId` vào prefix `tmp/<userId>/...` và kiểm tra trước khi `CopyObject` để tránh user khác copy nhầm file `tmp/`.

*(Lưu ý: mô hình `CopyObject` không bị race condition vỡ ảnh ở mốc hết hạn `tmp/` — nếu MinIO vừa xóa file `tmp/` trước đó, `CopyObject` sẽ trả `404` ngay trước khi ghi DB để yêu cầu upload lại.)*

Trong thực tế, bài toán avatar thường xử lý gọn theo 1 trong 2 cách thực dụng:
- **Ghi đè 1 key cố định (`avatars/<userId>.webp`):** `CopyObject` ghi đè thẳng lên key duy nhất của user và gắn `?v=<timestamp>` trong DB để phá cache trình duyệt/CDN. Mỗi user tối đa 1 file vĩnh viễn, triệt tiêu hoàn toàn lỗi #1 và #2 mà không cần bảng tracking hay Sweeper (đánh đổi là không có grace period 24h cho URL cũ).
- **Chấp nhận rò rỉ nhỏ (best-effort delete):** dùng key mới mỗi lần đổi và xóa file cũ kiểu best-effort; do xác suất sập giữa `CopyObject` và `UPDATE DB` rất thấp và dung lượng avatar nhỏ, có thể dọn định kỳ bằng script hiếm khi chạy.

### Bảng chọn nhanh theo bài toán

| Đặc điểm bài toán | Phương án phù hợp |
| --- | --- |
| 1 file nhỏ/bản ghi, ít sửa danh sách (vd: avatar, ảnh định danh) | `tmp/<userId>/...` + MinIO Lifecycle (kết hợp ghi đè key cố định hoặc best-effort delete). |
| Nhiều ảnh + video lớn (30MB), sửa thêm/bớt thường xuyên, cần grace period 24h, không gọi S3 trong transaction DB (vd: catalog sản phẩm, review) | Bảng tracking (`product_media_assets`) + `reconcileMediaAssets` + App Sweeper với lease `sweep_locked_until`. |

---

## 7. Bản đồ mã nguồn tham chiếu

- **ADR thiết kế:** `docs/adr/012-minio-presigned-product-media-uploads.md`
- **Migrations `catalog_db`:** `services/catalog-service/internal/store/migrations/` (`000001`–`000012`)
- **Migration runner:** `services/catalog-service/internal/store/migrate.go`
- **Cấp Presigned PUT URL & ghi `PENDING`:**
  - Sản phẩm: `services/catalog-service/internal/grpc/admin.go` (`CreateProductMediaUpload`)
  - Đánh giá: `services/catalog-service/internal/grpc/reviews.go` (`CreateReviewMediaUpload`)
- **Reconcile & Sweeper query:**
  - Sản phẩm & `SweepExpiredMedia`: `services/catalog-service/internal/store/admin.go` (`reconcileMediaAssets`, `SweepExpiredMedia`)
  - Đánh giá: `services/catalog-service/internal/store/reviews.go` (`reconcileReviewMediaAssets`, `orphanAllReviewMedia`, `RecordDeliveredOrder`)
- **MinIO client & Background Sweeper:**
  - `services/catalog-service/internal/media/minio.go` (`PresignPut`, `RemoveObject`)
  - `services/catalog-service/internal/media/sweeper.go` (`Sweeper.Start`, `Sweeper.RunOnce`)
  - Khởi chạy worker: `services/catalog-service/cmd/server/main.go`
- **RabbitMQ consumer (`OrderDelivered`):** `services/catalog-service/internal/events/consumer.go`
