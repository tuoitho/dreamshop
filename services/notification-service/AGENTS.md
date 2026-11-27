# Notification Service Instructions

These instructions apply to `services/notification-service/` in addition to the root [`AGENTS.md`](../../AGENTS.md).

## Ownership

This service owns:
- Customer and admin in-app notifications (`notifications`, `admin_notification_reads`).
- RabbitMQ event ingestion idempotency (`processed_events`) on queue `notification.events` (DLQ `notification.events.dlq`).
- Email rendering, SMTP dispatch (Mailpit in local dev), and delivery logs (`email_deliveries`).
- One-time WebSocket tickets (TTL 30s, single-use) and realtime notification streaming (`NotificationService.StreamNotifications`).

This service does not own:
- User accounts, profiles, or RBAC storage (resolved via `identity-service` private gRPC `50054`).
- Order or payment state (consumed asynchronously from RabbitMQ `ecommerce.events`).

## Local Port Topology

- HTTP (`/healthz`): `:8087`
- Private gRPC: `127.0.0.1:50057` (container `0.0.0.0:50057`)
- Database: `notification_db`
- Mailpit SMTP (local): `127.0.0.1:1025` (Web UI `http://127.0.0.1:8025`)
- Redis (optional): `127.0.0.1:6379` (one-time WS tickets + multi-replica fanout)
