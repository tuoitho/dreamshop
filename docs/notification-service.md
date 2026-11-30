# Kiến trúc & Vận hành Notification Service (RabbitMQ, Email & Realtime WebSocket)

Tài liệu này mô tả thiết kế đã triển khai, luồng xử lý event-driven qua RabbitMQ, mô hình dữ liệu, cơ chế realtime WebSocket đa replica, gửi email SMTP/Mailpit, hợp đồng API và cấu hình vận hành của `notification-service`.

- **ADR liên quan:** [ADR-017: Notification Service (Go), Mailpit Local Email và Realtime WebSocket](adr/017-notification-service-and-realtime-websocket.md), [ADR-002: Transactional Outbox](adr/002-transactional-outbox.md)
- **Tài liệu tham khảo nền tảng:** [Kiến trúc Messaging & Caching (RabbitMQ vs Redis Pub/Sub)](other/redis-pubsub-vs-rabbitmq.md)
- **Service Catalog:** [docs/steering/service-catalog.md](steering/service-catalog.md)

---

## 1. Tổng quan kiến trúc & ranh giới dịch vụ

`notification-service` (Go 1.24, HTTP `:8087`, private gRPC `127.0.0.1:50057`) là một **event-driven consumer độc lập**, sở hữu hoàn toàn nghiệp vụ thông báo in-app, email và luồng đẩy realtime cho cả khách hàng (`ecommerce-fe`) và quản trị viên (`admin-fe`).

```mermaid
flowchart LR
    Order["order-service"] -->|Transactional Outbox| RMQ[("RabbitMQ\necommerce.events")]
    Payment["payment-service"] -->|Transactional Outbox| RMQ

    RMQ -->|Queue: notification.events\nDLQ: notification.events.dlq| Notif["notification-service\n(Go :8087 / gRPC :50057)"]

    Notif -->|PostgreSQL| DB[("notification_db")]
    Notif -->|GetUser & CheckPermission\ngRPC :50054 / 500ms| Identity["identity-service"]
    Notif -->|SMTP :1025 / :587| SMTP["Mailpit (Local)\nhoặc SMTP Server"]
    Notif <-->|WS Ticket + Pub/Sub\nnotification:fanout| Redis[("Redis :6379")]

    Notif <-->|Private gRPC\nUnary + StreamNotifications| BFF["bff-service\n(Stateless Bridge)"]
    BFF <-->|REST + WebSocket\n/api/v1/...| Kong["Kong API Gateway\n(:8000 / :80)"]
    Kong <--> FE["ecommerce-fe (:5173)\nadmin-fe (:5174)"]
```

### Quy tắc ranh giới đã áp dụng

- **Cross-service bất đồng bộ đi qua RabbitMQ:** Không có service nào gọi đồng bộ sang `notification-service` để yêu cầu tạo thông báo. `order-service` và `payment-service` phát domain event qua Transactional Outbox lên exchange `ecommerce.events`; `notification-service` tự tiêu thụ bất đồng bộ.
- **Không truy cập chéo cơ sở dữ liệu:** `notification-service` chỉ đọc/ghi `notification_db`. Khi cần email người nhận hoặc kiểm tra quyền admin, service gọi private gRPC sang `identity-service` (`:50054`, timeout `500ms`).
- **BFF giữ stateless về miền nghiệp vụ:** `bff-service` không giữ Hub map, không giữ WebSocket ticket và không kết nối Redis/RabbitMQ; BFF chỉ làm cầu nối mỏng giữa HTTP/WebSocket công khai và private gRPC của `notification-service`.
- **Redis Pub/Sub chỉ dùng nội bộ (intra-service):** Kênh `notification:fanout` chỉ phục vụ đồng bộ realtime giữa các replica của riêng `notification-service`, không thay thế RabbitMQ cho domain event liên service.

---

## 2. Kiến trúc Event-Driven & Topology RabbitMQ

### 2.1. Exchange, Queue và DLQ trên toàn hệ thống

Hệ thống áp dụng mô hình **1 Topic Exchange dùng chung (`ecommerce.events`) + 1 Queue bền vững riêng cho mỗi Consumer Service**, kèm Dead-Letter Exchange `ecommerce.events.dlx` (`topic`, durable):

| Queue (+ DLQ tương ứng) | Consumer Service | Routing Keys đã bind | Nguồn khai báo |
| --- | --- | --- | --- |
| `notification.events`<br>`notification.events.dlq` | `notification-service` | `order.placed`, `order.confirmed`, `order.preparing`, `order.shipping`, `order.delivered`, `order.delivery_failed`, `order.cancelled`, `payment.succeeded`, `payment.failed`, `payment.refunded`, `payment.refund_failed` | `services/notification-service/internal/events/consumer.go` |
| `order.payment-events`<br>`order.payment-events.dlq` | `order-service` | `payment.succeeded`, `payment.failed`, `payment.refunded`, `payment.refund_failed` | `services/order-service/.../config/RabbitMqConfig.java` |
| `payment.order-events`<br>`payment.order-events.dlq` | `payment-service` | `order.payment.cancel_requested`, `order.payment.refund_requested` | `services/payment-service/internal/events/consumer.go` |
| `inventory.order-events`<br>`inventory.order-events.dlq` | `inventory-service` | `order.confirmed`, `order.reservation.release_requested`, `order.stock.restock_requested` | `services/inventory-service/internal/events/consumer.go` |
| `cart.order-events`<br>`cart.order-events.dlq` | `cart-service` | `order.placed`, `order.confirmed` | `services/cart-service/internal/events/consumer.go` |
| `catalog.order-events`<br>`catalog.order-events.dlq` | `catalog-service` | `order.delivered` | `services/catalog-service/internal/events/consumer.go` |

- **Fan-out đa service (Pub/Sub):** Một sự kiện như `order.confirmed` được RabbitMQ nhân bản thành các bản sao độc lập tới `notification.events`, `inventory.order-events` và `cart.order-events`.
- **Scale ngang trong cùng service (Competing Consumers):** Consumer của `notification-service` đăng ký với `autoAck = false`, `exclusive = false` và `Qos(10, 0, false)`. Khi chạy nhiều replica `notification-service`, RabbitMQ chia tải để mỗi message trong `notification.events` chỉ được giao cho 1 replica xử lý.

### 2.2. Định dạng Envelope và Cơ chế Retry / Idempotency

Mọi event tiêu thụ tại `services/notification-service/internal/events/processor.go` tuân theo JSON envelope:

```json
{
  "eventId": "uuid",
  "eventType": "OrderConfirmed",
  "eventVersion": 1,
  "occurredAt": "2026-11-27T07:00:00Z",
  "aggregateId": "order-uuid",
  "correlationId": "trace-id",
  "data": {
    "orderId": "order-uuid",
    "orderCode": "ORD-20261127-001",
    "userId": "user-uuid",
    "recipientName": "Nguyen Van A",
    "status": "CONFIRMED",
    "totalAmountMinor": 250000,
    "currency": "VND"
  }
}
```

- **Inbox Idempotency:** Trong cùng 1 transaction PostgreSQL, `RecordEventNotifications` chèn `event_id` vào `processed_events` và chèn bản ghi vào `notifications` (ràng buộc `UNIQUE (event_id, audience)`). Nếu `event_id` đã tồn tại, consumer đánh dấu `Duplicate = true`, bỏ qua side-effect (không push WebSocket lặp, không gửi email lặp) và `Ack` message.
- **Retry & Dead-Letter (`consumer.go`):**
  - Lỗi payload vĩnh viễn (`ErrPermanentMessage`, ví dụ JSON hỏng hoặc thiếu `eventId`): `Nack(false, false)` đẩy thẳng vào `notification.events.dlq`.
  - Lỗi tạm thời (ví dụ DB gián đoạn): tăng header `x-attempt`, bảo toàn routing key gốc trong header `x-original-routing-key`, republish lại vào `notification.events` tối đa **5 lần** (`maxDeliveryAttempts = 5`). Vượt quá 5 lần sẽ `Nack(false, false)` đẩy vào `notification.events.dlq`.
  - Khi mất kết nối AMQP, vòng lặp `Consumer.Run` tự động reconnect sau mỗi `1s`.

### 2.3. Ma trận 11 sự kiện tiêu thụ

Ánh xạ chi tiết được định nghĩa tại `services/notification-service/internal/domain/templates.go`:

| Routing Key | `eventType` | Nguồn phát | Thông báo Customer (`ecommerce-fe`) | Cảnh báo Admin (`admin-fe`) |
| --- | --- | --- | --- | --- |
| `order.placed` | `OrderPlaced` | `order-service` | In-app (`INFO`) + Email xác nhận đặt hàng | Không |
| `order.confirmed` | `OrderConfirmed` | `order-service` | In-app (`SUCCESS`) + Email xác nhận đơn | Không |
| `order.preparing` | `OrderPreparing` | `order-service` | In-app (`INFO`) + Email đang đóng gói | Không |
| `order.shipping` | `OrderShipping` | `order-service` | In-app (`INFO`) + Email đang giao (kèm hãng & mã vận đơn nếu có) | Không |
| `order.delivered` | `OrderDelivered` | `order-service` | In-app (`SUCCESS`) + Email mời đánh giá sản phẩm | Không |
| `order.delivery_failed` | `OrderDeliveryFailed` | `order-service` | In-app (`WARNING`) + Email giao hàng thất bại | In-app (`WARNING`) + **Email cảnh báo tới `ADMIN_ALERT_EMAIL`** |
| `order.cancelled` | `OrderCancelled` | `order-service` | In-app (`WARNING`) + Email hủy đơn (kèm lý do) | In-app (`WARNING`) nếu lý do là `PENDING_STOCK_TIMEOUT`, `PAYMENT_FAILED`, hoặc `PAYMENT_EXPIRED` |
| `payment.succeeded` | `PaymentSucceeded` | `payment-service` | In-app (`SUCCESS`) + Email thanh toán MoMo thành công | Không |
| `payment.failed` | `PaymentFailed` | `payment-service` | In-app (`WARNING`) + Email thanh toán MoMo thất bại | In-app (`WARNING`) |
| `payment.refunded` | `PaymentRefunded` | `payment-service` | In-app (`SUCCESS`) + Email hoàn tiền MoMo thành công | Không |
| `payment.refund_failed` | `PaymentRefundFailed` | `payment-service` | In-app (`WARNING`) + Email cập nhật hỗ trợ hoàn tiền | In-app (`CRITICAL`) + **Email `[CRITICAL]` tới `ADMIN_ALERT_EMAIL`** |

---

## 3. Mô hình dữ liệu (`notification_db`)

Migration tại `services/notification-service/internal/store/migrations/000001_create_notifications.up.sql` tự động chạy khi khởi động service (`store.Migrate`):

| Bảng | Vai trò | Ghi chú thiết kế |
| --- | --- | --- |
| `processed_events` | Inbox khử trùng RabbitMQ (`event_id PK`, `event_type`, `processed_at`) | Ghi chung transaction với `notifications`. |
| `notifications` | Lưu thông báo in-app (`audience IN ('CUSTOMER', 'ADMIN')`, `severity IN ('INFO', 'SUCCESS', 'WARNING', 'CRITICAL')`, `title`, `body`, `action_url`, `reference_type`, `reference_id`, `read_at`, `created_at`) | `UNIQUE (event_id, audience)`. Có 3 partial index: `notifications_customer_inbox_idx`, `notifications_customer_unread_idx`, `notifications_admin_feed_idx`. |
| `admin_notification_reads` | Trạng thái đã đọc theo từng quản trị viên (`PK (notification_id, admin_user_id)`, `read_at`, FK `ON DELETE CASCADE`) | Một cảnh báo `ADMIN` chỉ lưu 1 row duy nhất trong `notifications`; mỗi admin tự theo dõi trạng thái đọc riêng mà không nhân bản dữ liệu. |
| `email_deliveries` | Nhật ký gửi email (`event_id`, `recipient_email`, `subject`, `status IN ('SENT', 'FAILED', 'SKIPPED')`, `last_error`, `created_at`) | Dùng để kiểm tra audit và chẩn đoán lỗi SMTP / lookup email. |

---

## 4. Luồng Realtime WebSocket, One-Time Ticket & Scale đa Replica

### 4.1. Xác thực WebSocket 2 bước (One-Time Ticket)

Trình duyệt không thể gắn header `Authorization: Bearer ...` vào `new WebSocket(...)`, và hệ thống không đặt JWT dài hạn trên query string. Luồng kết nối diễn ra như sau:

```mermaid
sequenceDiagram
    autonumber
    participant Browser as Browser (FE / Admin FE)
    participant Kong as Kong Gateway
    participant BFF as bff-service (Stateless)
    participant Notif as notification-service
    participant Redis as Redis (:6379)

    Browser->>Kong: POST /api/v1/[admin/]notifications/ws-ticket (Bearer JWT)
    Kong->>BFF: Forward + X-User-Id / X-User-Roles (caller-context)
    BFF->>Notif: gRPC CreateWebSocketTicket(user_id, channel)
    Note over Notif: Nếu channel=ADMIN: CheckPermission("notification.admin.view")
    Notif->>Redis: SET notification:ws-ticket:<token> (TTL 30s)
    Notif-->>Browser: { ticket, expiresInSeconds: 30, wsPath: "/api/v1/ws/notifications" }

    Browser->>Kong: GET /api/v1/ws/notifications?ticket=<token> (WS Upgrade)
    Note over Kong: Strip X-User-Id / X-User-Roles; prod bật preserve_host: true
    Kong->>BFF: Forward WS Upgrade
    BFF->>Notif: gRPC StreamNotifications(ticket)
    Notif->>Redis: GETDEL notification:ws-ticket:<token> (atomic single-use)
    Notif-->>BFF: First stream event: { event: "connected", unreadCount }
    BFF-->>Browser: HTTP 101 Switching Protocols + JSON frame "connected"
```

- **Xác thực trước khi Upgrade (`services/bff-service/internal/http/notifications.go`):** BFF kiểm tra `Origin` (cho phép localhost `:5173`/`:5174`, `BFF_STOREFRONT_BASE_URL`, `r.Host` và `X-Forwarded-Host`), mở gRPC `StreamNotifications`, và đọc frame `"connected"` đầu tiên **trước** khi gọi `upgrader.Upgrade`. Nếu ticket sai/hết hạn/đã dùng, client nhận `HTTP 401 INVALID_WS_TICKET` thay vì socket bị nâng cấp rồi đóng đột ngột.
- **Fallback khi không có Redis:** Nếu `REDIS_ADDR` rỗng hoặc Redis tạm lỗi, `Hub` fallback sang map in-memory (`sync.RWMutex`) cho môi trường 1 replica.

### 4.2. Giao thức Frame & Heartbeat

| Frame `event` | Payload JSON | Tần suất / Thời điểm |
| --- | --- | --- |
| `connected` | `{ "event": "connected", "unreadCount": 3 }` | Ngay sau khi xác thực ticket thành công. |
| `notification` | `{ "event": "notification", "notification": { ... }, "unreadCount": 4 }` | Khi có thông báo mới khớp `CUSTOMER` (`userId`) hoặc `ADMIN`. |
| `ping` | `{ "event": "ping" }` (kèm WebSocket control `PingMessage`) | Định kỳ mỗi `25s` (`heartbeatInterval`); BFF đặt `ReadDeadline` `75s` và gia hạn khi nhận `Pong` hoặc frame từ client. |

### 4.3. Đồng bộ nhiều Replica & Tự phục hồi phía Frontend

1. **Persist-first:** Khi bất kỳ replica nào của `notification-service` nhận event từ RabbitMQ, nó commit vào `notification_db` trước rồi mới gọi `Hub.Publish`.
2. **Redis Pub/Sub nội bộ (`notification:fanout`):** `Hub.Publish` đẩy cục bộ (`deliverLocal`) cho các gRPC stream đang kết nối vào chính replica đó, đồng thời `PUBLISH` lên kênh `notification:fanout` kèm `SourceInstance` (hex 8-byte sinh lúc khởi động). Các replica khác chạy `RunRedisFanout`, bỏ qua message có `SourceInstance == instanceID` của chính mình và gọi `deliverLocal` cho các stream còn lại.
3. **Bảo vệ vòng lặp đọc:** Mỗi subscriber có buffered channel kích thước `32` và ghi non-blocking (`select { case ch <- notif: default: }`) để một kết nối chậm không chặn các user khác.
4. **Frontend Reconnect & Re-sync:** Cả `ecommerce-fe/src/hooks/use-notifications.ts` và `admin-fe/src/hooks/use-admin-notifications.ts` tự động xin ticket mới và reconnect với backoff `[2s, 5s, 10s, 20s, 30s]`. Ngay khi `ws.onopen` thành công sau reconnect, hook gọi lại `GET /api/v1/[admin/]notifications?page=1&pageSize=20` để đồng bộ bù các thông báo phát sinh trong thời gian rớt mạng.

---

## 5. Gửi Email (SMTP / Mailpit) & Phân quyền RBAC

### 5.1. Chính sách gửi Email

- **Non-blocking best-effort:** Lỗi tra cứu email (`IdentityService.GetUser`) hoặc lỗi kết nối SMTP được log và ghi vào bảng `email_deliveries` (`FAILED` / `SKIPPED`), **không** rollback transaction in-app notification và **không** cản trở WebSocket push.
- **Định dạng & bảo mật (`services/notification-service/internal/email/smtp.go`):**
  - Tự động gửi MIME `multipart/alternative` gồm cả `text/plain` và `text/html` (UTF-8, base64, tự escape HTML).
  - Tự nâng cấp `STARTTLS` (`TLS 1.2+`) nếu SMTP server hỗ trợ; dùng `PLAIN` auth khi `SMTP_USERNAME` được cấu hình; timeout mặc định `5s`.
  - Nếu `SMTP_HOST` để trống, sender log thông tin và bỏ qua an toàn mà không trả lỗi.
- **Môi trường Local (Mailpit):** Foundation Compose chạy `axllent/mailpit:latest` (SMTP `:1025`, Web UI `http://127.0.0.1:8025`) để kiểm tra trực tiếp email HTML/text đã gửi.

### 5.2. Phân quyền Admin (`notification.admin.view`)

- Flyway migration `V16__add_notification_permissions.sql` trong `identity-service` tạo quyền `notification.admin.view` và gán cho role `ADMIN`.
- Tất cả RPC admin (`ListAdminNotifications`, `GetAdminUnreadCount`, `MarkAdminNotificationRead`, `MarkAllAdminNotificationsRead`, và `CreateWebSocketTicket` với `channel = "ADMIN"`) đều kiểm tra `IdentityService.CheckPermission(admin_user_id, "notification.admin.view")`.
- Chính sách fail-closed: thiếu quyền trả `403 NOTIFICATION_PERMISSION_DENIED`; `identity-service` không khả dụng trả `503 AUTHORIZATION_UNAVAILABLE`.
- Trên `admin-fe`, chuông thông báo trên `AdminShell` chỉ kích hoạt và mở WebSocket khi phiên đăng nhập có quyền `notification.admin.view`.

---

## 6. Hợp đồng API (REST công khai & Private gRPC)

### 6.1. Endpoint công khai qua Kong → `bff-service`

| Method & Path | Bảo vệ Kong | Quyền / Kênh | Mô tả |
| --- | --- | --- | --- |
| `GET /api/v1/notifications` | `caller-context` (JWT) | Customer | Danh sách thông báo phân trang (`page`, `pageSize` 1–100, `unreadOnly`, `after` RFC3339) kèm `unreadCount`. |
| `GET /api/v1/notifications/unread-count` | `caller-context` (JWT) | Customer | Số lượng thông báo chưa đọc. |
| `PATCH /api/v1/notifications/{id}/read` | `caller-context` (JWT) | Customer | Đánh dấu 1 thông báo đã đọc; trả về `notification` + `unreadCount` mới. |
| `POST /api/v1/notifications/read-all` | `caller-context` (JWT) | Customer | Đánh dấu tất cả thông báo của khách hàng là đã đọc (`updatedCount`, `unreadCount`). |
| `POST /api/v1/notifications/ws-ticket` | `caller-context` (JWT) | Customer | Cấp one-time WebSocket ticket (`CUSTOMER`, TTL `30s`). |
| `GET /api/v1/admin/notifications` | `caller-context` (JWT) | `notification.admin.view` | Danh sách cảnh báo vận hành (`page`, `pageSize`, `unreadOnly`, `severity`, `after`) kèm `unreadCount` theo từng admin. |
| `GET /api/v1/admin/notifications/unread-count` | `caller-context` (JWT) | `notification.admin.view` | Số cảnh báo chưa đọc của admin hiện tại. |
| `PATCH /api/v1/admin/notifications/{id}/read` | `caller-context` (JWT) | `notification.admin.view` | Đánh dấu 1 cảnh báo đã đọc cho admin hiện tại. |
| `POST /api/v1/admin/notifications/read-all` | `caller-context` (JWT) | `notification.admin.view` | Đánh dấu tất cả cảnh báo là đã đọc cho admin hiện tại. |
| `POST /api/v1/admin/notifications/ws-ticket` | `caller-context` (JWT) | `notification.admin.view` | Cấp one-time WebSocket ticket (`ADMIN`, TTL `30s`). |
| `GET /api/v1/ws/notifications?ticket=...` | Strip `X-User-Id` / `X-User-Roles` | One-time ticket | Nâng cấp WebSocket RFC 6455 nhận push realtime. |

- Toàn bộ REST endpoint trả về đúng chuẩn envelope `{ "data": ..., "message": "..." }` và được khóa hợp đồng 2 chiều tại `contracts/http-snapshots/bff-notifications.json`.

### 6.2. Mã lỗi REST chuẩn

| HTTP Status | Error `code` | Nguyên nhân |
| --- | --- | --- |
| `400` | `INVALID_PARAMETER` | `page`/`pageSize`/`id`/`after` không hợp lệ. |
| `401` | `INVALID_WS_TICKET` | Thiếu ticket, ticket không hợp lệ, đã sử dụng hoặc hết hạn. |
| `403` | `NOTIFICATION_PERMISSION_DENIED` | Thiếu quyền `notification.admin.view` trên kênh admin. |
| `403` | `ORIGIN_NOT_ALLOWED` | Header `Origin` của WebSocket handshake không thuộc danh sách cho phép. |
| `404` | `NOTIFICATION_NOT_FOUND` | Không tìm thấy thông báo (hoặc không thuộc người gọi). |
| `503` | `AUTHORIZATION_UNAVAILABLE` | Không gọi được `identity-service` để kiểm tra quyền. |
| `503` | `NOTIFICATION_UNAVAILABLE` | `notification-service` tạm thời không phản hồi. |

### 6.3. Private gRPC Contract (`ecommerce.notification.v1.NotificationService`)

Định nghĩa tại `contracts/proto/notification/v1/notification.proto`:

- Customer unary RPCs: `ListNotifications`, `GetUnreadCount`, `MarkNotificationRead`, `MarkAllNotificationsRead`.
- Admin unary RPCs: `ListAdminNotifications`, `GetAdminUnreadCount`, `MarkAdminNotificationRead`, `MarkAllAdminNotificationsRead`.
- Realtime RPCs: `CreateWebSocketTicket`, `StreamNotifications` (server streaming).

---

## 7. Cấu hình biến môi trường

### 7.1. `notification-service`

| Biến | Bắt buộc | Mặc định (`config.go`) | Mặc định local (`scripts/start-local`) | Production (`compose.production.yml`) | Mô tả |
| --- | --- | --- | --- | --- | --- |
| `DATABASE_URL` | Có | `""` | `postgres://...@127.0.0.1:5432/notification_db?sslmode=disable` | `postgres://...@postgres:5432/notification_db?sslmode=disable` | Chuỗi kết nối PostgreSQL `notification_db`. |
| `HTTP_ADDR` | Không | `:8087` | `:8087` | `:8087` | Địa chỉ HTTP nội bộ phục vụ `/healthz`. |
| `GRPC_ADDR` | Không | `127.0.0.1:50057` | `127.0.0.1:50057` | `0.0.0.0:50057` | Địa chỉ lắng nghe private gRPC. |
| `RABBITMQ_URL` | Khuyến nghị | `""` (tắt consumer) | `amqp://...@127.0.0.1:5672/` | `amqp://...@rabbitmq:5672/` | URL RabbitMQ tiêu thụ `notification.events`. |
| `REDIS_ADDR` | Không | `""` (in-memory) | `127.0.0.1:6379` | `redis:6379` | Địa chỉ Redis lưu WS ticket và Pub/Sub `notification:fanout`. |
| `REDIS_PASSWORD` | Không | `""` | `""` | *(tùy chọn)* | Mật khẩu Redis nếu bật ACL/auth. |
| `IDENTITY_GRPC_ADDR` | Không | `127.0.0.1:50054` | `127.0.0.1:50054` | `identity-service:50054` | Địa chỉ private gRPC của `identity-service`. |
| `IDENTITY_GRPC_TIMEOUT` | Không | `500ms` | `500ms` | `500ms` | Timeout cho `CheckPermission` và `GetUser`. |
| `WS_TICKET_TTL` | Không | `30s` | `30s` | `30s` | Thời hạn hiệu lực của one-time WebSocket ticket. |
| `SMTP_HOST` | Không | `""` (skip email) | `127.0.0.1` | `${SMTP_HOST:-}` | Host SMTP (Mailpit ở local hoặc SMTP server thật). |
| `SMTP_PORT` | Không | `1025` | `1025` | `${SMTP_PORT:-587}` | Cổng SMTP. |
| `SMTP_USERNAME` | Không | `""` | `""` | `${SMTP_USERNAME:-}` | Tài khoản xác thực SMTP (nếu có). |
| `SMTP_PASSWORD` | Không | `""` | `""` | `${SMTP_PASSWORD:-}` | Mật khẩu xác thực SMTP (nếu có). |
| `SMTP_FROM` | Không | `DreamShop <no-reply@dreamshop.local>` | `DreamShop <no-reply@dreamshop.local>` | `${SMTP_FROM:-...}` | Địa chỉ `From` trong header email. |
| `ADMIN_ALERT_EMAIL` | Không | `""` | `admin@example.com` | `${ADMIN_ALERT_EMAIL:-}` | Email nhận cảnh báo vận hành (`order.delivery_failed`, `payment.refund_failed`). |
| `STOREFRONT_BASE_URL` | Không | `http://localhost:5173` | `http://localhost:5173` | `${STOREFRONT_BASE_URL:-/}` | Base URL tạo link CTA trong email khách hàng. |
| `ADMIN_BASE_URL` | Không | `http://localhost:5174` | `http://localhost:5174` | `${ADMIN_BASE_URL:-/admin}` | Base URL tạo link CTA trong email cảnh báo admin. |

### 7.2. `bff-service`

| Biến | Local | Production | Mô tả |
| --- | --- | --- | --- |
| `BFF_NOTIFICATION_GRPC_ADDR` | `127.0.0.1:50057` | `notification-service:50057` | Địa chỉ gRPC của `notification-service`. |
| `BFF_NOTIFICATION_GRPC_TIMEOUT` | `3s` | `3s` | Timeout cho các unary gRPC call sang `notification-service`. |
| `BFF_STOREFRONT_BASE_URL` | `http://localhost:5173` | `/` | Dùng để cho phép `Origin` hợp lệ khi mở WebSocket. |

---

## 8. Vận hành & Kiểm thử Local

### 8.1. Thứ tự khởi chạy

`order-service` phát các sự kiện mới (`order.preparing`, `order.shipping`, `order.delivery_failed`, `order.cancelled`) với cờ `mandatory` trên RabbitMQ, nên cần khởi chạy `notification-service` để bind queue `notification.events`.

```powershell
# 1. Khởi động hạ tầng (PostgreSQL, Redis, RabbitMQ, MinIO, Mailpit, Kong)
make infra-up

# 2. Khởi động Identity trước (cung cấp gRPC :50054)
make identity

# 3. Khởi động notification-service và các service liên quan
make notification
make bff
```

### 8.2. Điểm kiểm tra nhanh

- **Health check:** `GET http://127.0.0.1:8087/healthz`
- **Mailpit Web UI (xem email đã gửi):** `http://127.0.0.1:8025`
- **RabbitMQ Management (kiểm tra queue `notification.events` & `notification.events.dlq`):** `http://127.0.0.1:15672`

### 8.3. Lệnh kiểm chứng (Verification Gates)

```powershell
make verify SERVICE=contracts
make verify SERVICE=notification-service
make verify SERVICE=bff-service
make verify SERVICE=ecommerce-fe
make verify SERVICE=admin-fe
make verify SERVICE=e2e
```
