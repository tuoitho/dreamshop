package realtime

import (
	"context"
	"errors"
	"testing"
	"time"

	"ecommerce.local/notification-service/internal/domain"
)

func TestHubOneTimeTicketAndPubSub(t *testing.T) {
	ctx := context.Background()
	hub := NewHub(5*time.Second, nil)

	ticket, err := hub.IssueTicket(ctx, "user-1", domain.AudienceCustomer)
	if err != nil {
		t.Fatalf("IssueTicket: %v", err)
	}
	payload, err := hub.ConsumeTicket(ctx, ticket)
	if err != nil {
		t.Fatalf("ConsumeTicket first time: %v", err)
	}
	if payload.UserID != "user-1" || payload.Channel != domain.AudienceCustomer {
		t.Fatalf("unexpected payload: %+v", payload)
	}
	if _, err := hub.ConsumeTicket(ctx, ticket); !errors.Is(err, domain.ErrInvalidTicket) {
		t.Fatalf("expected second ConsumeTicket to fail with ErrInvalidTicket, got %v", err)
	}

	custCh, custCancel := hub.Subscribe(domain.AudienceCustomer, "user-1")
	defer custCancel()
	adminCh, adminCancel := hub.Subscribe(domain.AudienceAdmin, "admin-1")
	defer adminCancel()

	hub.Publish(ctx, &domain.Notification{ID: "n1", Audience: domain.AudienceCustomer, UserID: "user-1", Title: "Hello"})
	hub.Publish(ctx, &domain.Notification{ID: "n2", Audience: domain.AudienceAdmin, Title: "Alert"})

	select {
	case n := <-custCh:
		if n.ID != "n1" {
			t.Fatalf("got %s, want n1", n.ID)
		}
	case <-time.After(time.Second):
		t.Fatal("timed out waiting for customer notification")
	}

	select {
	case n := <-adminCh:
		if n.ID != "n2" {
			t.Fatalf("got %s, want n2", n.ID)
		}
	case <-time.After(time.Second):
		t.Fatal("timed out waiting for admin alert")
	}
}
