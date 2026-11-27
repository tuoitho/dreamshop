# ADR-017: Notification Service (Go), Mailpit Local Email và Realtime WebSocket

**Status**: Accepted — 2026-11-27

## Context

Hệ thống đã phát các domain event (`OrderPlaced`, `OrderConfirmed`, `OrderDelivered`, `PaymentSucceeded`, `PaymentFailed`, `PaymentRefunded`, `PaymentRefundFailed`) lên RabbitMQ (`ecommerce.events`), nhưng chưa có kênh gửi email xác nhận/cập nhật trạng thái đơn hàng hoặc thông báo in-app theo thời gian thực cho khách hàng (`ecommerce-fe`) và vận hành viên (`admin-fe`). Đồng thời `order-service` chưa phát sự kiện cho các bước chuyển trạng thái `PREPARING`, `SHIPPING`, `DELIVERY_FAILED`, `CANCELLED`, và `IdentityService.GetUser` đã có trong protobuf nhưng chưa gắn implementation vào gRPC server.

## Decision

- **Dịch vụ độc lập `notification-service` bằng Go 1.24 + PostgreSQL `notification_db`:** Đặt ranh giới sở hữu toàn bộ nghiệp vụ thông báo (inbox sự kiện `processed_events`, bảng `notifications`, bảng trạng thái đọc theo từng admin `admin_notification_reads`, nhật ký gửi email `email_deliveries`) trong `services/notification-service/` (HTTP `:8087`, private gRPC `127.0.0.1:50057`). Không dùng Node.js hay Socket.IO ở backend để giữ nhất quán stack Go/Java và hợp đồng Buf gRPC.
- **Lắng nghe RabbitMQ với Inbox Idempotency:** Subscribe queue bền vững `notification.events` (DLQ `notification.events.dlq`) trên exchange `ecommerce.events` cho các sự kiện đơn hàng và thanh toán (`order.placed`, `order.confirmed`, `order.preparing`, `order.shipping`, `order.delivered`, `order.delivery_failed`, `order.cancelled`, `payment.succeeded`, `payment.failed`, `payment.refunded`, `payment.refund_failed`). Khử trùng bằng `processed_events(event_id)` trong cùng transaction với việc lưu `notifications`.
- **Sự kiện additive từ `order-service`:** Bổ sung 4 sự kiện additive `OrderPreparing` (`order.preparing`), `OrderShipping` (`order.shipping`), `OrderDeliveryFailed` (`order.delivery_failed`), và `OrderCancelled` (`order.cancelled`) qua Transactional Outbox hiện có (ADR-002).
- **Lấy email người nhận qua private gRPC (`IdentityService.GetUser`):** Cài đặt `IdentityService.GetUser` trong `identity-service` trên listener gRPC `:50054` sẵn có. `notification-service` gọi `GetUser` qua private gRPC với timeout ngắn (`500ms`) khi cần gửi email; không truy cập chéo `identity_db`. Lỗi gửi email (SMTP hoặc lookup user) được ghi nhận trong `email_deliveries` và không làm rollback việc lưu thông báo in-app.
- **Mailpit cho email local:** Thêm container `mailpit` (`axllent/mailpit:latest`, SMTP `:1025`, Web UI `127.0.0.1:8025`) vào `deployments/docker/compose.foundation.yml`.
- **WebSocket realtime chuẩn (RFC 6455) với One-Time Ticket:** `bff-service` giữ tính stateless bằng cách cầu nối WebSocket (`GET /api/v1/ws/notifications?ticket=...`) với gRPC server-streaming (`NotificationService.StreamNotifications`). Luồng xác thực gồm 2 bước: client đã đăng nhập gọi `POST /api/v1/notifications/ws-ticket` (hoặc `/api/v1/admin/notifications/ws-ticket` yêu cầu quyền `notification.admin.view`) qua Kong `caller-context` để nhận ticket ngẫu nhiên TTL 30 giây dùng 1 lần (lưu trên Redis nếu có `REDIS_ADDR`, fallback in-memory), sau đó mở WebSocket qua route công khai `/api/v1/ws/notifications` (strip `X-User-Id`/`X-User-Roles`, bật `preserve_host: true` trên production Kong). `notification-service` hỗ trợ Redis Pub/Sub nội bộ (`notification:fanout`) để phân phối realtime xuyên nhiều replica, trong khi `notification_db` luôn là nguồn chân lý để client đồng bộ bù sau reconnect.
- **RBAC cho Admin Alerts:** Thêm quyền `notification.admin.view` (gán cho role `ADMIN`) qua Flyway migration `V16__add_notification_permissions.sql` và kiểm tra qua Identity private gRPC trước khi đọc, đánh dấu đã đọc, hoặc cấp WebSocket ticket kênh `ADMIN`.

## Consequences

+ Khách hàng nhận đủ email thật (xem trực tiếp tại Mailpit `:8025`) và chuông thông báo realtime trên Storefront; quản trị viên nhận cảnh báo vận hành tức thời (`WARNING`/`CRITICAL`) trên Admin Console.
+ Giữ tuyệt đối ranh giới microservice: không đọc chéo DB, không đặt state vào BFF, và tận dụng hạ tầng Redis (`:6379`) cho ticket + fanout nội bộ.
+ Toàn bộ mở rộng sự kiện ở `order-service` và gRPC `GetUser` ở `identity-service` là additive, tương thích ngược hoàn toàn.
− `order-service` phát thêm 4 routing key mới qua outbox `mandatory`; môi trường chạy đầy đủ cần khởi chạy `notification-service` (hoặc bind queue `notification.events`) để các event này được tiêu thụ.
→ Không truy cập `identity_db`, `order_db` hoặc `payment_db` từ `notification-service`; không đặt JWT access token vào WebSocket query string (luôn dùng one-time ticket TTL ngắn); không dùng Redis Pub/Sub để thay thế RabbitMQ cho domain event xuyên service; không thay thế WebSocket thuần bằng Socket.IO/Node.js khi chưa có ADR thay thế.
