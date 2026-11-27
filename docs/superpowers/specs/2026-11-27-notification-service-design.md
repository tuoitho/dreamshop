# Notification Service (Email, In-App Bell & Realtime WebSocket) — Design Specification

**Date:** 2026-11-27  
**Related ADR:** [ADR-017](../../adr/017-notification-service-and-realtime-websocket.md)  
**Mode Lock:** Mode 2 (`Shape-Locked Mock E2E` via `contracts/http-snapshots/bff-notifications.json` + Playwright `routeWebSocket`)

---

## 1. Scope & Goals

Xây dựng `notification-service` bằng Go 1.24 cùng toàn bộ chuỗi tích hợp end-to-end:

1. **Event-driven Ingestion (`RabbitMQ`):** Lắng nghe `ecommerce.events` qua queue `notification.events` (DLQ `notification.events.dlq`) với inbox idempotency (`processed_events`) trên `notification_db`.
2. **Additive Order Events (`order-service`):** Phát bổ sung `OrderPreparing` (`order.preparing`), `OrderShipping` (`order.shipping`), `OrderDeliveryFailed` (`order.delivery_failed`), `OrderCancelled` (`order.cancelled`) qua Transactional Outbox.
3. **Identity Lookup & RBAC (`identity-service`):** Cài đặt `IdentityService.GetUser` trên private gRPC `:50054` để lấy email/tên người dùng đúng boundary; thêm quyền `notification.admin.view` (gán cho `ADMIN`).
4. **Local Email via Mailpit:** Thêm dịch vụ `mailpit` (SMTP `:1025`, UI `127.0.0.1:8025`) vào `deployments/docker/compose.foundation.yml` và gửi email HTML/text từ `notification-service`.
5. **Public REST + Realtime WebSocket (`Kong` + `bff-service`):**
   - Customer REST: `/api/v1/notifications`, `/api/v1/notifications/unread-count`, `/api/v1/notifications/{id}/read`, `/api/v1/notifications/read-all`, `/api/v1/notifications/ws-ticket`.
   - Admin REST: `/api/v1/admin/notifications`, `/api/v1/admin/notifications/unread-count`, `/api/v1/admin/notifications/{id}/read`, `/api/v1/admin/notifications/read-all`, `/api/v1/admin/notifications/ws-ticket`.
   - WebSocket: `GET /api/v1/ws/notifications?ticket=<one-time-ticket>` (BFF bridge giữa WebSocket chuẩn RFC 6455 và gRPC server streaming `NotificationService.StreamNotifications`).
6. **Frontend Notification Bells & Full Pages (`ecommerce-fe` & `admin-fe`):**
   - `ecommerce-fe`: Chuông thông báo trên `SiteHeader` cho khách hàng đã đăng nhập (unread badge, dropdown hiển thị tối đa **8 thông báo gần nhất** + nút **"Xem tất cả thông báo"**, đánh dấu đã đọc/tất cả, điều hướng tới đơn hàng, nhận realtime qua WebSocket + toast + reconnect re-sync) và trang đầy đủ **`/thong-bao`** (lọc `Tất cả` / `Chưa đọc`, phân trang, đồng bộ tức thời với badge chuông).
   - `admin-fe`: Chuông cảnh báo vận hành trên `AdminShell` (ẩn nếu thiếu quyền `notification.admin.view`, phân biệt mức độ `CRITICAL`/`WARNING`/`INFO`, popover hiển thị tối đa **8 cảnh báo gần nhất** + nút **"Xem tất cả cảnh báo"**, đánh dấu đã đọc theo từng admin, realtime WebSocket + toast) và trang đầy đủ **`/notifications`** trên sidebar (lọc `Tất cả` / `Chưa đọc` và theo mức độ `CRITICAL`/`WARNING`/`INFO`, phân trang, deep-link mở thẳng `OrderDetailSheet`).

---

## 2. Architecture Decisions Recorded

| Decision | Choice | Rationale |
| --- | --- | --- |
| Runtime & language | Go 1.24 (`services/notification-service`) | Đồng nhất 5/7 backend Go hiện có, tái dùng pattern AMQP/pgx/gRPC/Buf, nhẹ RAM cho long-lived streams. |
| Ports | HTTP `:8087`, gRPC `127.0.0.1:50057` | Nối tiếp topology hiện tại (`payment-service` `:8086` / `:50056`), không xung đột cổng nào. |
| Admin unread state | Bảng `admin_notification_reads(notification_id, admin_user_id, read_at)` | Một cảnh báo admin lưu 1 row duy nhất (`audience='ADMIN'`), mỗi admin có trạng thái đã đọc độc lập mà không nhân bản dữ liệu. |
| WebSocket Auth | One-time ticket (`POST .../ws-ticket`, TTL 30s, Redis `GETDEL` + in-memory fallback) | `new WebSocket()` không gửi được header `Authorization`; tránh rò JWT vào query string và giữ nguyên `caller-context` trên Kong. |
| Realtime Fanout | gRPC server stream (`notification-service` → `bff-service`) + Redis Pub/Sub nội bộ (`notification:fanout`) | BFF giữ hoàn toàn stateless; nhiều replica `notification-service` đồng bộ realtime qua Redis Pub/Sub nội bộ theo `redis-pubsub-vs-rabbitmq.md`. |
| Email Failure Policy | Non-blocking best-effort với log + bảng `email_deliveries` | In-app notification và WebSocket push không bị chặn/rollback nếu SMTP hoặc `GetUser` lỗi tạm thời. |
| Admin Alert Email | Gửi email cảnh báo tới `ADMIN_ALERT_EMAIL` (default `admin@example.com` ở local) khi `payment.refund_failed` hoặc `order.delivery_failed` | Vận hành viên nhận cảnh báo nghiêm trọng cả trên Admin Bell lẫn Mailpit. |

---

## 3. Surface Map & Dependency Order

**Dependency Order:**
`contracts` → (`identity-service`, `order-service`) → `notification-service` → `bff-service` → (`ecommerce-fe`, `admin-fe`) → `e2e`

| Surface | Classification | Ownership / Paths | Verification Gate |
| --- | --- | --- | --- |
| `contracts` | `CONTRACT` (additive) | `contracts/proto/notification/v1/notification.proto`, `contracts/go/notification/v1/*`, `contracts/java/.../notification/v1/*`, `contracts/http-snapshots/bff-notifications.json` | `make verify SERVICE=contracts` |
| `identity-service` | `PROVIDER` (additive) | `IdentityGrpcService.java`, `GrpcServerLifecycle.java`, `V16__add_notification_permissions.sql`, tests | `make verify SERVICE=identity-service` |
| `order-service` | `PROVIDER` (additive events) | `RabbitMqConfig.java`, `OrderTransactionStepService.java`, `OrderLifecycleService.java`, `PaymentEventConsumer.java`, `OrderReconciliationScheduler.java`, tests | `make verify SERVICE=order-service` |
| `notification-service` | `NEW SERVICE` | `services/notification-service/**`, `go.work` | `make verify SERVICE=notification-service` |
| `bff-service` | `CONSUMER` + `GATEWAY` | `services/bff-service/**`, `deployments/kong/kong.yaml`, `deployments/kong/kong-production.yaml` | `make verify SERVICE=bff-service` |
| `deployments` & `scripts` | `INFRA / OPS` | `deployments/docker/compose.foundation.yml`, `deployments/docker/compose.production.yml`, `deployments/postgres/init/01-create-databases.sql`, `Makefile`, `scripts/start-local/main.go`, `docs/steering/service-catalog.md`, `AGENTS.md` | `make check-boundaries`, `go test ./scripts/...` |
| `ecommerce-fe` | `CONSUMER` (UI) | `ecommerce-fe/src/lib/types.ts`, `api.ts`, `hooks/use-notifications.ts`, `components/layout/notification-bell.tsx`, `site-header.tsx`, tests | `make verify SERVICE=ecommerce-fe` |
| `admin-fe` | `CONSUMER` (UI) | `admin-fe/src/lib/permissions.ts`, `types.ts`, `api.ts`, `hooks/use-admin-notifications.ts`, `components/layout/admin-notification-bell.tsx`, `admin-shell.tsx`, tests | `make verify SERVICE=admin-fe` |
| `e2e` | `E2E` (Mode 2 Lock) | `e2e/tests/mode2/storefront-notifications.spec.ts`, `e2e/tests/mode2/admin/admin-notifications.spec.ts`, existing spec stubs, `e2e/reports/notifications/report.md` | `make verify SERVICE=e2e` |

---

## 4. Acceptance Criteria & Verification Matrix

| ID | Acceptance Criterion | Verification Level |
| --- | --- | --- |
| AC-1 | `contracts/proto/notification/v1/notification.proto` passes `buf format`, `buf lint`, `buf breaking`, and generates synchronized Go/Java stubs. | `unit/slice` (`make verify SERVICE=contracts`) |
| AC-2 | `identity-service` serves `IdentityService.GetUser` on `:50054` (UUID validation, `NOT_FOUND`, returns email + full_name) and seeds `notification.admin.view` assigned to `ADMIN`. | `unit/slice` (`make verify SERVICE=identity-service`) |
| AC-3 | `order-service` records additive outbox events for `PREPARING`, `SHIPPING`, `DELIVERY_FAILED`, and `CANCELLED` (customer, admin, payment failed, timeout reconciliation) alongside existing events. | `unit/slice` (`make verify SERVICE=order-service`) |
| AC-4 | `notification-service` idempotently consumes all 11 order/payment events (`processed_events`), stores customer notifications and admin alerts, sends SMTP emails (Mailpit-compatible), enforces `notification.admin.view` on admin RPCs, issues/consumes one-time WS tickets, and streams live notifications over gRPC. | `unit/slice` (`make verify SERVICE=notification-service`) |
| AC-5 | `bff-service` exposes `/api/v1/notifications/**`, `/api/v1/admin/notifications/**`, and WebSocket `/api/v1/ws/notifications?ticket=...`, preserves repo REST envelopes, locks `contracts/http-snapshots/bff-notifications.json`, and Kong dev/prod configs pass validation tests. | `unit/slice` (`make verify SERVICE=bff-service`) |
| AC-6 | `ecommerce-fe` displays the notification bell for authenticated customers, loads unread badge & list, marks single/all read, receives live WebSocket notifications (updating badge + list + toast), and handles reconnect/logout cleanly. | `unit/slice` + `mock-e2e` + `visual` |
| AC-7 | `admin-fe` displays the admin alert bell gated by `notification.admin.view`, renders `CRITICAL`/`WARNING` alerts, marks single/all read, and receives live WebSocket alerts. | `unit/slice` + `mock-e2e` + `visual` |
| AC-8 | All boundaries (`make check-boundaries`), `go test ./scripts/...`, and `make verify SERVICE=e2e` (with `--repeat-each=3` on new specs + visual report) pass cleanly. | `mock-e2e` + `visual` |
