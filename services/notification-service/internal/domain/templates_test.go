package domain

import (
	"strings"
	"testing"
)

func TestRenderForEventCoversCustomerAndAdminScenarios(t *testing.T) {
	baseData := OrderEventData{
		OrderID:         "ord-123",
		OrderCode:       "ORD-20261127-001",
		UserID:          "user-1",
		ShippingCarrier: "GHN",
		TrackingNumber:  "GHN999",
		AmountMinor:     1500000,
	}

	t.Run("delivered reminds customer to review", func(t *testing.T) {
		res := RenderForEvent("order.delivered", "OrderDelivered", "evt-1", baseData, "http://localhost:5173", "http://localhost:5174")
		if res.Customer == nil {
			t.Fatal("expected customer notification")
		}
		if res.Admin != nil {
			t.Fatal("expected no admin alert for normal delivery")
		}
		if !strings.Contains(res.Customer.Title, "Đánh giá") || res.Customer.ActionURL != "/don-hang/ord-123" {
			t.Fatalf("unexpected customer notification: %+v", res.Customer)
		}
		mail := res.CustomerEmail("cust@example.com", "Nguyen Van A")
		if mail == nil || !strings.Contains(mail.HTMLBody, "http://localhost:5173/don-hang/ord-123") {
			t.Fatalf("unexpected email: %+v", mail)
		}
	})

	t.Run("delivery failed notifies customer and alerts admin", func(t *testing.T) {
		d := baseData
		d.Reason = "Khong nghe may"
		res := RenderForEvent("order.delivery_failed", "OrderDeliveryFailed", "evt-2", d, "http://localhost:5173", "http://localhost:5174")
		if res.Customer == nil || res.Customer.Severity != SeverityWarning {
			t.Fatalf("expected WARNING customer notification, got %+v", res.Customer)
		}
		if res.Admin == nil || res.Admin.Severity != SeverityWarning || res.Admin.Audience != AudienceAdmin {
			t.Fatalf("expected WARNING admin alert, got %+v", res.Admin)
		}
		if res.AdminEmail == nil || res.AdminEmail("admin@example.com") == nil {
			t.Fatal("expected admin alert email builder")
		}
	})

	t.Run("payment refund failed raises CRITICAL admin alert", func(t *testing.T) {
		d := baseData
		d.Message = "MoMo 503"
		res := RenderForEvent("payment.refund_failed", "PaymentRefundFailed", "evt-3", d, "http://localhost:5173", "http://localhost:5174")
		if res.Customer == nil {
			t.Fatal("expected customer notification")
		}
		if res.Admin == nil || res.Admin.Severity != SeverityCritical {
			t.Fatalf("expected CRITICAL admin alert, got %+v", res.Admin)
		}
		adminMail := res.AdminEmail("admin@example.com")
		if adminMail == nil || !strings.Contains(adminMail.Subject, "CRITICAL") {
			t.Fatalf("expected critical admin email, got %+v", adminMail)
		}
	})

	t.Run("user cancellation does not spam admin alerts, timeout cancellation does", func(t *testing.T) {
		userCancel := baseData
		userCancel.Reason = "USER_CANCELLED"
		r1 := RenderForEvent("order.cancelled", "OrderCancelled", "evt-4", userCancel, "http://localhost:5173", "http://localhost:5174")
		if r1.Customer == nil || r1.Admin != nil {
			t.Fatalf("expected only customer notification for user cancel, got cust=%v admin=%v", r1.Customer, r1.Admin)
		}

		sysCancel := baseData
		sysCancel.Reason = "PENDING_STOCK_TIMEOUT"
		r2 := RenderForEvent("order.cancelled", "OrderCancelled", "evt-5", sysCancel, "http://localhost:5173", "http://localhost:5174")
		if r2.Customer == nil || r2.Admin == nil {
			t.Fatalf("expected both customer and admin alert for timeout cancel, got cust=%v admin=%v", r2.Customer, r2.Admin)
		}
	})

	t.Run("retry redelivery with queue name as routing key still renders via eventType", func(t *testing.T) {
		res := RenderForEvent("notification.events", "OrderDelivered", "evt-retry-1", baseData, "http://localhost:5173", "http://localhost:5174")
		if res.Customer == nil {
			t.Fatal("expected customer notification when routingKey is queue name on retry")
		}
		if res.Customer.EventType != "OrderDelivered" {
			t.Fatalf("EventType = %q, want OrderDelivered", res.Customer.EventType)
		}
	})
}
