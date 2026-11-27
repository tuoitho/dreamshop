package grpc

import (
	"context"
	"net"
	"testing"
	"time"

	notificationv1 "ecommerce.local/contracts/go/notification/v1"
	"ecommerce.local/notification-service/internal/domain"
	"ecommerce.local/notification-service/internal/identity"
	"ecommerce.local/notification-service/internal/realtime"
	"google.golang.org/grpc"
	"google.golang.org/grpc/codes"
	"google.golang.org/grpc/credentials/insecure"
	"google.golang.org/grpc/status"
)

type stubRepo struct {
	customerUnread int64
	adminUnread    int64
}

func (s *stubRepo) ListCustomerNotifications(context.Context, domain.ListFilter) (*domain.ListResult, error) {
	return &domain.ListResult{Page: 1, PageSize: 20, UnreadCount: s.customerUnread}, nil
}
func (s *stubRepo) GetCustomerUnreadCount(context.Context, string) (int64, error) {
	return s.customerUnread, nil
}
func (s *stubRepo) MarkCustomerNotificationRead(_ context.Context, userID, id string) (*domain.Notification, int64, error) {
	now := time.Now().UTC()
	return &domain.Notification{ID: id, Audience: domain.AudienceCustomer, UserID: userID, Read: true, ReadAt: &now, CreatedAt: now}, 0, nil
}
func (s *stubRepo) MarkAllCustomerNotificationsRead(context.Context, string) (int64, int64, error) {
	return 2, 0, nil
}
func (s *stubRepo) ListAdminNotifications(context.Context, domain.ListFilter) (*domain.ListResult, error) {
	return &domain.ListResult{Page: 1, PageSize: 20, UnreadCount: s.adminUnread}, nil
}
func (s *stubRepo) GetAdminUnreadCount(context.Context, string) (int64, error) {
	return s.adminUnread, nil
}
func (s *stubRepo) MarkAdminNotificationRead(_ context.Context, _, id string) (*domain.Notification, int64, error) {
	now := time.Now().UTC()
	return &domain.Notification{ID: id, Audience: domain.AudienceAdmin, Read: true, ReadAt: &now, CreatedAt: now}, 0, nil
}
func (s *stubRepo) MarkAllAdminNotificationsRead(context.Context, string) (int64, int64, error) {
	return 1, 0, nil
}

type stubIdentity struct {
	allow bool
	err   error
}

func (s *stubIdentity) CheckPermission(context.Context, string, string) (bool, error) {
	return s.allow, s.err
}
func (s *stubIdentity) GetUser(context.Context, string) (*identity.UserProfile, error) { return nil, nil }
func (s *stubIdentity) Close() error                                                   { return nil }

func TestAdminPermissionAndWebSocketStreaming(t *testing.T) {
	lis, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatalf("listen: %v", err)
	}
	defer func() { _ = lis.Close() }()

	hub := realtime.NewHub(10*time.Second, nil)
	ident := &stubIdentity{allow: false}
	repo := &stubRepo{customerUnread: 3, adminUnread: 1}
	srv := NewServer(repo, ident, hub)
	srv.SetHeartbeatInterval(50 * time.Millisecond)

	gs := grpc.NewServer()
	notificationv1.RegisterNotificationServiceServer(gs, srv)
	go func() { _ = gs.Serve(lis) }()
	defer gs.Stop()

	conn, err := grpc.NewClient(lis.Addr().String(), grpc.WithTransportCredentials(insecure.NewCredentials()))
	if err != nil {
		t.Fatalf("dial: %v", err)
	}
	defer func() { _ = conn.Close() }()
	client := notificationv1.NewNotificationServiceClient(conn)

	// Denied admin ticket
	_, err = client.CreateWebSocketTicket(context.Background(), &notificationv1.CreateWebSocketTicketRequest{
		UserId:  "admin-1",
		Channel: domain.AudienceAdmin,
	})
	if status.Code(err) != codes.PermissionDenied {
		t.Fatalf("expected PermissionDenied for admin without permission, got %v", err)
	}

	// Customer ticket + realtime stream
	ticketResp, err := client.CreateWebSocketTicket(context.Background(), &notificationv1.CreateWebSocketTicketRequest{
		UserId:  "cust-1",
		Channel: domain.AudienceCustomer,
	})
	if err != nil || ticketResp.GetTicket() == "" {
		t.Fatalf("CreateWebSocketTicket failed: %v", err)
	}

	ctx, cancel := context.WithTimeout(context.Background(), 3*time.Second)
	defer cancel()
	stream, err := client.StreamNotifications(ctx, &notificationv1.StreamNotificationsRequest{Ticket: ticketResp.GetTicket()})
	if err != nil {
		t.Fatalf("StreamNotifications: %v", err)
	}

	first, err := stream.Recv()
	if err != nil || first.GetEvent() != "connected" || first.GetUnreadCount() != 3 {
		t.Fatalf("unexpected connected event: %+v err=%v", first, err)
	}

	// Publish live notification
	repo.customerUnread = 4
	hub.Publish(context.Background(), &domain.Notification{
		ID:        "notif-live-1",
		Audience:  domain.AudienceCustomer,
		UserID:    "cust-1",
		EventType: "OrderShipping",
		Severity:  domain.SeverityInfo,
		Title:     "Đơn hàng đang được giao",
		Body:      "GHN đã nhận hàng",
		CreatedAt: time.Now().UTC(),
	})

	for {
		ev, err := stream.Recv()
		if err != nil {
			t.Fatalf("stream recv: %v", err)
		}
		if ev.GetEvent() == "ping" {
			continue
		}
		if ev.GetEvent() != "notification" || ev.GetNotification().GetId() != "notif-live-1" || ev.GetUnreadCount() != 4 {
			t.Fatalf("unexpected live event: %+v", ev)
		}
		break
	}
}
