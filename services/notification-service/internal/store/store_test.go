package store

import (
	"context"
	"os"
	"testing"

	"ecommerce.local/notification-service/internal/domain"
	"github.com/jackc/pgx/v5/pgxpool"
)

func testPool(t *testing.T) *pgxpool.Pool {
	t.Helper()
	databaseURL := os.Getenv("DATABASE_URL")
	if databaseURL == "" {
		t.Skip("DATABASE_URL not set")
	}
	ctx := context.Background()
	pool, err := pgxpool.New(ctx, databaseURL)
	if err != nil {
		t.Fatalf("connect pool: %v", err)
	}
	t.Cleanup(pool.Close)
	if err := pool.Ping(ctx); err != nil {
		t.Fatalf("ping database: %v", err)
	}
	return pool
}

func TestStoreIntegrationMigrationsIdempotencyAndPerAdminReads(t *testing.T) {
	pool := testPool(t)
	ctx := context.Background()

	if err := Migrate(ctx, pool); err != nil {
		t.Fatalf("migrate: %v", err)
	}
	if err := Migrate(ctx, pool); err != nil {
		t.Fatalf("re-migrate must be idempotent: %v", err)
	}

	if _, err := pool.Exec(ctx, `TRUNCATE TABLE admin_notification_reads, notifications, processed_events, email_deliveries CASCADE`); err != nil {
		t.Fatalf("truncate tables: %v", err)
	}

	repo := New(pool)

	custNotif := &domain.Notification{
		Audience:      domain.AudienceCustomer,
		UserID:        "user-1",
		EventID:       "evt-int-1",
		EventType:     "OrderDeliveryFailed",
		Severity:      domain.SeverityWarning,
		Title:         "Giao hàng không thành công #ORD-1",
		Body:          "Không liên hệ được",
		ActionURL:     "/don-hang/ord-1",
		ReferenceType: "ORDER",
		ReferenceID:   "ord-1",
	}
	adminNotif := &domain.Notification{
		Audience:      domain.AudienceAdmin,
		UserID:        "",
		EventID:       "evt-int-1",
		EventType:     "OrderDeliveryFailed",
		Severity:      domain.SeverityWarning,
		Title:         "Giao hàng thất bại #ORD-1",
		Body:          "Kiểm tra đơn ORD-1",
		ActionURL:     "/orders?orderId=ord-1",
		ReferenceType: "ORDER",
		ReferenceID:   "ord-1",
	}

	out1, err := repo.RecordEventNotifications(ctx, "evt-int-1", "OrderDeliveryFailed", custNotif, adminNotif)
	if err != nil || out1.Duplicate || out1.CustomerNotification == nil || out1.AdminNotification == nil {
		t.Fatalf("first RecordEventNotifications failed: out=%+v err=%v", out1, err)
	}
	out2, err := repo.RecordEventNotifications(ctx, "evt-int-1", "OrderDeliveryFailed", custNotif, adminNotif)
	if err != nil || !out2.Duplicate {
		t.Fatalf("duplicate RecordEventNotifications expected Duplicate=true, got out=%+v err=%v", out2, err)
	}

	// Customer inbox + mark read
	custPage, err := repo.ListCustomerNotifications(ctx, domain.ListFilter{UserID: "user-1", Page: 1, PageSize: 20})
	if err != nil || custPage.UnreadCount != 1 || len(custPage.Items) != 1 {
		t.Fatalf("ListCustomerNotifications: page=%+v err=%v", custPage, err)
	}
	markedCust, unreadAfterCust, err := repo.MarkCustomerNotificationRead(ctx, "user-1", out1.CustomerNotification.ID)
	if err != nil || !markedCust.Read || unreadAfterCust != 0 {
		t.Fatalf("MarkCustomerNotificationRead: notif=%+v unread=%d err=%v", markedCust, unreadAfterCust, err)
	}

	// Per-admin read independence: admin-A reads alert, admin-B still sees it unread.
	markedAdmA, unreadA, err := repo.MarkAdminNotificationRead(ctx, "admin-A", out1.AdminNotification.ID)
	if err != nil || !markedAdmA.Read || unreadA != 0 {
		t.Fatalf("MarkAdminNotificationRead admin-A: notif=%+v unread=%d err=%v", markedAdmA, unreadA, err)
	}
	unreadB, err := repo.GetAdminUnreadCount(ctx, "admin-B")
	if err != nil || unreadB != 1 {
		t.Fatalf("expected admin-B unreadCount=1, got %d err=%v", unreadB, err)
	}
	updatedB, unreadAfterAllB, err := repo.MarkAllAdminNotificationsRead(ctx, "admin-B")
	if err != nil || updatedB != 1 || unreadAfterAllB != 0 {
		t.Fatalf("MarkAllAdminNotificationsRead admin-B: updated=%d unread=%d err=%v", updatedB, unreadAfterAllB, err)
	}

	if err := repo.RecordEmailDelivery(ctx, "evt-int-1", "user@example.com", "Subject", "SENT", ""); err != nil {
		t.Fatalf("RecordEmailDelivery: %v", err)
	}
}
