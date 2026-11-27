package events

import (
	"context"
	"errors"
	"testing"
	"time"

	"ecommerce.local/notification-service/internal/domain"
	"ecommerce.local/notification-service/internal/identity"
	"ecommerce.local/notification-service/internal/store"
)

type fakeRepo struct {
	seen     map[string]bool
	saved    []*domain.Notification
	mailLogs []string
}

func (f *fakeRepo) RecordEventNotifications(_ context.Context, eventID, _ string, customer, admin *domain.Notification) (*store.RecordEventOutcome, error) {
	if f.seen == nil {
		f.seen = map[string]bool{}
	}
	if f.seen[eventID] {
		return &store.RecordEventOutcome{Duplicate: true}, nil
	}
	f.seen[eventID] = true
	out := &store.RecordEventOutcome{}
	if customer != nil {
		c := *customer
		c.ID = "cust-" + eventID
		c.CreatedAt = time.Now().UTC()
		f.saved = append(f.saved, &c)
		out.CustomerNotification = &c
	}
	if admin != nil {
		a := *admin
		a.ID = "adm-" + eventID
		a.CreatedAt = time.Now().UTC()
		f.saved = append(f.saved, &a)
		out.AdminNotification = &a
	}
	return out, nil
}

func (f *fakeRepo) RecordEmailDelivery(_ context.Context, _, recipientEmail, _, status, _ string) error {
	f.mailLogs = append(f.mailLogs, status+":"+recipientEmail)
	return nil
}

type fakeIdentity struct {
	profile *identity.UserProfile
	err     error
}

func (f *fakeIdentity) CheckPermission(context.Context, string, string) (bool, error) { return true, nil }
func (f *fakeIdentity) GetUser(context.Context, string) (*identity.UserProfile, error) {
	return f.profile, f.err
}
func (f *fakeIdentity) Close() error { return nil }

type fakeSender struct {
	sent []*domain.EmailMessage
	err  error
}

func (f *fakeSender) Send(_ context.Context, msg *domain.EmailMessage) error {
	if f.err != nil {
		return f.err
	}
	f.sent = append(f.sent, msg)
	return nil
}

type fakePublisher struct {
	published []*domain.Notification
}

func (f *fakePublisher) Publish(_ context.Context, n *domain.Notification) {
	f.published = append(f.published, n)
}

func TestProcessorIdempotencyRealtimeAndEmail(t *testing.T) {
	repo := &fakeRepo{}
	ident := &fakeIdentity{profile: &identity.UserProfile{UserID: "u-1", Email: "cust@example.com", FullName: "Minh"}}
	sender := &fakeSender{}
	pub := &fakePublisher{}
	proc := NewProcessor(repo, ident, sender, pub, "http://localhost:5173", "http://localhost:5174", "admin@example.com")

	payload := []byte(`{
		"eventId": "evt-refund-fail-1",
		"eventType": "PaymentRefundFailed",
		"data": {
			"orderId": "ord-9",
			"orderCode": "ORD-009",
			"userId": "u-1",
			"message": "MoMo rejected"
		}
	}`)

	if err := proc.Process(context.Background(), "payment.refund_failed", payload); err != nil {
		t.Fatalf("first Process: %v", err)
	}
	// Duplicate delivery must be a no-op
	if err := proc.Process(context.Background(), "payment.refund_failed", payload); err != nil {
		t.Fatalf("duplicate Process: %v", err)
	}

	if len(repo.saved) != 2 {
		t.Fatalf("saved notifications = %d, want 2 (customer + admin)", len(repo.saved))
	}
	if len(pub.published) != 2 {
		t.Fatalf("published realtime notifications = %d, want 2", len(pub.published))
	}
	if len(sender.sent) != 2 {
		t.Fatalf("sent emails = %d, want 2 (customer + admin alert)", len(sender.sent))
	}
}

func TestProcessorEmailFailureDoesNotFailEventProcessing(t *testing.T) {
	repo := &fakeRepo{}
	ident := &fakeIdentity{profile: &identity.UserProfile{UserID: "u-1", Email: "cust@example.com", FullName: "Minh"}}
	sender := &fakeSender{err: errors.New("smtp dial refused")}
	pub := &fakePublisher{}
	proc := NewProcessor(repo, ident, sender, pub, "http://localhost:5173", "http://localhost:5174", "")

	payload := []byte(`{"eventId":"evt-ok-1","eventType":"OrderDelivered","data":{"orderId":"ord-1","orderCode":"ORD-1","userId":"u-1"}}`)
	if err := proc.Process(context.Background(), "order.delivered", payload); err != nil {
		t.Fatalf("expected SMTP error not to fail event processing, got %v", err)
	}
	if len(pub.published) != 1 || len(repo.mailLogs) != 1 || repo.mailLogs[0] != "FAILED:cust@example.com" {
		t.Fatalf("unexpected state pub=%d logs=%v", len(pub.published), repo.mailLogs)
	}
}
