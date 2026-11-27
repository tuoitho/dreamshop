package http

import (
	"context"
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"ecommerce.local/bff-service/internal/notification"
	notificationv1 "ecommerce.local/contracts/go/notification/v1"
	"github.com/gorilla/websocket"
	"google.golang.org/grpc/codes"
	"google.golang.org/grpc/status"
)

type fakeNotificationStream struct {
	events []*notificationv1.StreamNotificationsResponse
	idx    int
	err    error
}

func (f *fakeNotificationStream) Recv() (*notificationv1.StreamNotificationsResponse, error) {
	if f.err != nil {
		return nil, f.err
	}
	if f.idx >= len(f.events) {
		return nil, io.EOF
	}
	ev := f.events[f.idx]
	f.idx++
	return ev, nil
}

type fakeNotificationClient struct {
	listCustomerResp *notificationv1.ListNotificationsResponse
	unreadCustomer   int64
	markReadResp     *notificationv1.MarkNotificationReadResponse
	markAllResp      *notificationv1.MarkAllNotificationsReadResponse

	listAdminResp  *notificationv1.ListAdminNotificationsResponse
	unreadAdmin    int64
	markAdminResp  *notificationv1.MarkAdminNotificationReadResponse
	markAllAdmResp *notificationv1.MarkAllAdminNotificationsReadResponse

	ticketResp   *notificationv1.CreateWebSocketTicketResponse
	stream       notification.Stream
	streamCalled bool
	err          error
}

func (f *fakeNotificationClient) ListNotifications(context.Context, *notificationv1.ListNotificationsRequest) (*notificationv1.ListNotificationsResponse, error) {
	if f.err != nil {
		return nil, f.err
	}
	return f.listCustomerResp, nil
}
func (f *fakeNotificationClient) GetUnreadCount(context.Context, string) (*notificationv1.GetUnreadCountResponse, error) {
	if f.err != nil {
		return nil, f.err
	}
	return &notificationv1.GetUnreadCountResponse{UnreadCount: f.unreadCustomer}, nil
}
func (f *fakeNotificationClient) MarkNotificationRead(context.Context, string, string) (*notificationv1.MarkNotificationReadResponse, error) {
	if f.err != nil {
		return nil, f.err
	}
	return f.markReadResp, nil
}
func (f *fakeNotificationClient) MarkAllNotificationsRead(context.Context, string) (*notificationv1.MarkAllNotificationsReadResponse, error) {
	if f.err != nil {
		return nil, f.err
	}
	return f.markAllResp, nil
}
func (f *fakeNotificationClient) ListAdminNotifications(context.Context, *notificationv1.ListAdminNotificationsRequest) (*notificationv1.ListAdminNotificationsResponse, error) {
	if f.err != nil {
		return nil, f.err
	}
	return f.listAdminResp, nil
}
func (f *fakeNotificationClient) GetAdminUnreadCount(context.Context, string) (*notificationv1.GetAdminUnreadCountResponse, error) {
	if f.err != nil {
		return nil, f.err
	}
	return &notificationv1.GetAdminUnreadCountResponse{UnreadCount: f.unreadAdmin}, nil
}
func (f *fakeNotificationClient) MarkAdminNotificationRead(context.Context, string, string) (*notificationv1.MarkAdminNotificationReadResponse, error) {
	if f.err != nil {
		return nil, f.err
	}
	return f.markAdminResp, nil
}
func (f *fakeNotificationClient) MarkAllAdminNotificationsRead(context.Context, string) (*notificationv1.MarkAllAdminNotificationsReadResponse, error) {
	if f.err != nil {
		return nil, f.err
	}
	return f.markAllAdmResp, nil
}
func (f *fakeNotificationClient) CreateWebSocketTicket(context.Context, string, string) (*notificationv1.CreateWebSocketTicketResponse, error) {
	if f.err != nil {
		return nil, f.err
	}
	return f.ticketResp, nil
}
func (f *fakeNotificationClient) StreamNotifications(context.Context, string) (notification.Stream, error) {
	f.streamCalled = true
	if f.err != nil {
		return nil, f.err
	}
	return f.stream, nil
}

func TestNotificationsWebSocketRejectsInvalidTicketAndStreamsLiveEvents(t *testing.T) {
	t.Run("missing ticket returns 401", func(t *testing.T) {
		mux := http.NewServeMux()
		NewNotificationsHandler(&fakeNotificationClient{}, "http://localhost:5173").Register(mux)
		rec := httptest.NewRecorder()
		mux.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, "/api/v1/ws/notifications", nil))
		if rec.Code != http.StatusUnauthorized {
			t.Fatalf("status = %d, want 401", rec.Code)
		}
	})

	t.Run("expired ticket returns 401 before upgrade", func(t *testing.T) {
		client := &fakeNotificationClient{
			stream: &fakeNotificationStream{err: status.Error(codes.Unauthenticated, "expired")},
		}
		mux := http.NewServeMux()
		NewNotificationsHandler(client, "http://localhost:5173").Register(mux)
		rec := httptest.NewRecorder()
		mux.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, "/api/v1/ws/notifications?ticket=bad", nil))
		if rec.Code != http.StatusUnauthorized {
			t.Fatalf("status = %d, want 401", rec.Code)
		}
	})

	t.Run("valid ticket upgrades websocket and pumps connected + live notification", func(t *testing.T) {
		client := &fakeNotificationClient{
			stream: &fakeNotificationStream{
				events: []*notificationv1.StreamNotificationsResponse{
					{Event: "connected", UnreadCount: 1},
					{
						Event:       "notification",
						UnreadCount: 2,
						Notification: &notificationv1.NotificationItem{
							Id:            "notif-ws-1",
							Audience:      "CUSTOMER",
							EventType:     "OrderDelivered",
							Severity:      "SUCCESS",
							Title:         "Giao thành công #ORD-1",
							Body:          "Đừng quên đánh giá sản phẩm nhé!",
							ActionUrl:     "/don-hang/ord-1",
							ReferenceType: "ORDER",
							ReferenceId:   "ord-1",
							Read:          false,
							CreatedAt:     "2026-11-27T10:00:00Z",
						},
					},
				},
			},
		}
		mux := http.NewServeMux()
		NewNotificationsHandler(client, "http://localhost:5173").Register(mux)
		ts := httptest.NewServer(mux)
		defer ts.Close()

		wsURL := "ws" + strings.TrimPrefix(ts.URL, "http") + "/api/v1/ws/notifications?ticket=valid-123"
		conn, resp, err := websocket.DefaultDialer.Dial(wsURL, http.Header{"Origin": []string{"http://localhost:5173"}})
		if err != nil {
			t.Fatalf("dial websocket: %v (resp=%v)", err, resp)
		}
		defer func() { _ = conn.Close() }()

		var f1, f2 wsFrame
		if err := conn.ReadJSON(&f1); err != nil {
			t.Fatalf("read first frame: %v", err)
		}
		if f1.Event != "connected" || f1.UnreadCount == nil || *f1.UnreadCount != 1 {
			t.Fatalf("unexpected connected frame: %+v", f1)
		}
		if err := conn.ReadJSON(&f2); err != nil {
			t.Fatalf("read second frame: %v", err)
		}
		if f2.Event != "notification" || f2.Notification == nil || f2.Notification.ID != "notif-ws-1" || f2.UnreadCount == nil || *f2.UnreadCount != 2 {
			t.Fatalf("unexpected notification frame: %+v", f2)
		}
	})

	t.Run("disallowed origin returns 403 without consuming one-time ticket", func(t *testing.T) {
		client := &fakeNotificationClient{
			stream: &fakeNotificationStream{
				events: []*notificationv1.StreamNotificationsResponse{{Event: "connected", UnreadCount: 0}},
			},
		}
		mux := http.NewServeMux()
		NewNotificationsHandler(client, "").Register(mux)
		req := httptest.NewRequest(http.MethodGet, "/api/v1/ws/notifications?ticket=valid-123", nil)
		req.Host = "bff-service:8080"
		req.Header.Set("Origin", "https://evil.example.com")
		rec := httptest.NewRecorder()
		mux.ServeHTTP(rec, req)
		if rec.Code != http.StatusForbidden {
			t.Fatalf("status = %d, want 403", rec.Code)
		}
		if client.streamCalled {
			t.Fatal("StreamNotifications must not be called when Origin is rejected")
		}
	})

	t.Run("same-origin production request behind Kong proxy with X-Forwarded-Host upgrades cleanly", func(t *testing.T) {
		client := &fakeNotificationClient{
			stream: &fakeNotificationStream{
				events: []*notificationv1.StreamNotificationsResponse{{Event: "connected", UnreadCount: 5}},
			},
		}
		mux := http.NewServeMux()
		NewNotificationsHandler(client, "").Register(mux)
		ts := httptest.NewServer(mux)
		defer ts.Close()

		wsURL := "ws" + strings.TrimPrefix(ts.URL, "http") + "/api/v1/ws/notifications?ticket=prod-123"
		headers := http.Header{
			"Origin":           []string{"https://shop.example.com"},
			"X-Forwarded-Host": []string{"shop.example.com"},
		}
		conn, resp, err := websocket.DefaultDialer.Dial(wsURL, headers)
		if err != nil {
			t.Fatalf("expected Kong forwarded same-origin WS dial to succeed, got err=%v resp=%v", err, resp)
		}
		defer func() { _ = conn.Close() }()

		var f1 wsFrame
		if err := conn.ReadJSON(&f1); err != nil {
			t.Fatalf("read connected frame: %v", err)
		}
		if f1.Event != "connected" || f1.UnreadCount == nil || *f1.UnreadCount != 5 {
			t.Fatalf("unexpected connected frame: %+v", f1)
		}
	})
}

func TestNotificationsContractSnapshots(t *testing.T) {
	snapshotPath := resolveContractSnapshotPath("bff-notifications.json")
	sampleCust := &notificationv1.NotificationItem{
		Id:            "11111111-1111-4111-8111-111111111111",
		Audience:      "CUSTOMER",
		EventType:     "OrderDelivered",
		Severity:      "SUCCESS",
		Title:         "Giao thành công #ORD-20261127-001 — Đánh giá ngay!",
		Body:          "Đơn hàng ORD-20261127-001 đã giao thành công. Hãy chia sẻ trải nghiệm của bạn bằng cách đánh giá sản phẩm nhé!",
		ActionUrl:     "/don-hang/ord-1",
		ReferenceType: "ORDER",
		ReferenceId:   "ord-1",
		Read:          false,
		CreatedAt:     "2026-11-27T05:00:00Z",
	}
	sampleCustRead := &notificationv1.NotificationItem{
		Id:            "11111111-1111-4111-8111-111111111112",
		Audience:      "CUSTOMER",
		EventType:     "OrderConfirmed",
		Severity:      "INFO",
		Title:         "Đơn hàng #ORD-20261127-000 đã được xác nhận",
		Body:          "Đơn hàng ORD-20261127-000 đã được xác nhận và đang được chuẩn bị.",
		ActionUrl:     "/don-hang/ord-0",
		ReferenceType: "ORDER",
		ReferenceId:   "ord-0",
		Read:          true,
		ReadAt:        "2026-11-27T04:05:00Z",
		CreatedAt:     "2026-11-27T04:00:00Z",
	}
	sampleAdmin := &notificationv1.NotificationItem{
		Id:            "22222222-2222-4222-8222-222222222222",
		Audience:      "ADMIN",
		EventType:     "PaymentRefundFailed",
		Severity:      "CRITICAL",
		Title:         "CẦN XỬ LÝ: Hoàn tiền MoMo thất bại #ORD-20261127-009",
		Body:          "Hoàn tiền tự động cho đơn ORD-20261127-009 thất bại (MoMo 503). Vui lòng thực hiện hoàn tiền thủ công trên Admin Console.",
		ActionUrl:     "/orders?orderId=ord-9",
		ReferenceType: "ORDER",
		ReferenceId:   "ord-9",
		Read:          false,
		CreatedAt:     "2026-11-27T05:10:00Z",
	}
	sampleAdminRead := &notificationv1.NotificationItem{
		Id:            "22222222-2222-4222-8222-222222222223",
		Audience:      "ADMIN",
		EventType:     "PaymentFailed",
		Severity:      "WARNING",
		Title:         "Thanh toán MoMo thất bại #ORD-20261127-008",
		Body:          "Giao dịch thanh toán MoMo cho đơn ORD-20261127-008 thất bại.",
		ActionUrl:     "/orders?orderId=ord-8",
		ReferenceType: "ORDER",
		ReferenceId:   "ord-8",
		Read:          true,
		ReadAt:        "2026-11-27T04:12:00Z",
		CreatedAt:     "2026-11-27T04:10:00Z",
	}

	okClient := &fakeNotificationClient{
		listCustomerResp: &notificationv1.ListNotificationsResponse{
			Items:       []*notificationv1.NotificationItem{sampleCust, sampleCustRead},
			Page:        1,
			PageSize:    20,
			TotalItems:  2,
			TotalPages:  1,
			UnreadCount: 1,
		},
		unreadCustomer: 1,
		markReadResp: &notificationv1.MarkNotificationReadResponse{
			Notification: sampleCustRead,
			UnreadCount:  0,
		},
		markAllResp: &notificationv1.MarkAllNotificationsReadResponse{
			UpdatedCount: 1,
			UnreadCount:  0,
		},
		listAdminResp: &notificationv1.ListAdminNotificationsResponse{
			Items:       []*notificationv1.NotificationItem{sampleAdmin, sampleAdminRead},
			Page:        1,
			PageSize:    20,
			TotalItems:  2,
			TotalPages:  1,
			UnreadCount: 1,
		},
		unreadAdmin: 1,
		markAdminResp: &notificationv1.MarkAdminNotificationReadResponse{
			Notification: sampleAdminRead,
			UnreadCount:  0,
		},
		markAllAdmResp: &notificationv1.MarkAllAdminNotificationsReadResponse{
			UpdatedCount: 1,
			UnreadCount:  0,
		},
		ticketResp: &notificationv1.CreateWebSocketTicketResponse{
			Ticket:           "ws-ticket-demo-001",
			ExpiresInSeconds: 30,
		},
	}

	mux := http.NewServeMux()
	NewNotificationsHandler(okClient, "http://localhost:5173").Register(mux)

	cases := []struct {
		key      string
		method   string
		path     string
		endpoint string
		caller   string
		client   *fakeNotificationClient
	}{
		{"notifications_list_200", http.MethodGet, "/api/v1/notifications?page=1&pageSize=20", "GET /api/v1/notifications", "user-1", okClient},
		{"notifications_unread_count_200", http.MethodGet, "/api/v1/notifications/unread-count", "GET /api/v1/notifications/unread-count", "user-1", okClient},
		{"notifications_mark_read_200", http.MethodPatch, "/api/v1/notifications/" + sampleCust.Id + "/read", "PATCH /api/v1/notifications/{id}/read", "user-1", okClient},
		{"notifications_read_all_200", http.MethodPost, "/api/v1/notifications/read-all", "POST /api/v1/notifications/read-all", "user-1", okClient},
		{"notifications_ws_ticket_200", http.MethodPost, "/api/v1/notifications/ws-ticket", "POST /api/v1/notifications/ws-ticket", "user-1", okClient},
		{"notifications_unauthorized_401", http.MethodGet, "/api/v1/notifications", "GET /api/v1/notifications", "", okClient},
		{"admin_notifications_list_200", http.MethodGet, "/api/v1/admin/notifications?page=1&pageSize=20", "GET /api/v1/admin/notifications", "admin-1", okClient},
		{"admin_notifications_unread_count_200", http.MethodGet, "/api/v1/admin/notifications/unread-count", "GET /api/v1/admin/notifications/unread-count", "admin-1", okClient},
		{"admin_notifications_mark_read_200", http.MethodPatch, "/api/v1/admin/notifications/" + sampleAdmin.Id + "/read", "PATCH /api/v1/admin/notifications/{id}/read", "admin-1", okClient},
		{"admin_notifications_read_all_200", http.MethodPost, "/api/v1/admin/notifications/read-all", "POST /api/v1/admin/notifications/read-all", "admin-1", okClient},
		{"admin_notifications_ws_ticket_200", http.MethodPost, "/api/v1/admin/notifications/ws-ticket", "POST /api/v1/admin/notifications/ws-ticket", "admin-1", okClient},
		{"admin_notifications_forbidden_403", http.MethodGet, "/api/v1/admin/notifications", "GET /api/v1/admin/notifications", "user-1", &fakeNotificationClient{err: notification.ErrPermissionDenied}},
	}

	for _, tc := range cases {
		t.Run(tc.key, func(t *testing.T) {
			localMux := mux
			if tc.client != okClient {
				localMux = http.NewServeMux()
				NewNotificationsHandler(tc.client, "http://localhost:5173").Register(localMux)
			}
			req := httptest.NewRequest(tc.method, tc.path, nil)
			if tc.caller != "" {
				req.Header.Set("X-User-Id", tc.caller)
			}
			rec := httptest.NewRecorder()
			localMux.ServeHTTP(rec, req)

			var parsed map[string]any
			if err := json.Unmarshal(rec.Body.Bytes(), &parsed); err != nil {
				t.Fatalf("invalid json response: %v", err)
			}
			assertOrRecordContractSnapshot(t, snapshotPath, "bff-notifications", tc.key, "bff-service", tc.endpoint, nil, rec)
		})
	}
}
