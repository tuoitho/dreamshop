package http

import (
	"context"
	"errors"
	"io"
	"net/http"
	"net/url"
	"strconv"
	"strings"
	"time"

	"ecommerce.local/bff-service/internal/notification"
	notificationv1 "ecommerce.local/contracts/go/notification/v1"
	"github.com/gorilla/websocket"
	"google.golang.org/grpc/codes"
	"google.golang.org/grpc/status"
)

type notificationDTO struct {
	ID            string `json:"id"`
	Audience      string `json:"audience"`
	EventType     string `json:"eventType"`
	Severity      string `json:"severity"`
	Title         string `json:"title"`
	Body          string `json:"body"`
	ActionURL     string `json:"actionUrl"`
	ReferenceType string `json:"referenceType"`
	ReferenceID   string `json:"referenceId"`
	Read          bool   `json:"read"`
	ReadAt        string `json:"readAt,omitempty"`
	CreatedAt     string `json:"createdAt"`
}

type notificationPageData struct {
	Items       []notificationDTO `json:"items"`
	Page        int32             `json:"page"`
	PageSize    int32             `json:"pageSize"`
	TotalItems  int64             `json:"totalItems"`
	TotalPages  int32             `json:"totalPages"`
	UnreadCount int64             `json:"unreadCount"`
}

type unreadCountData struct {
	UnreadCount int64 `json:"unreadCount"`
}

type markNotificationReadData struct {
	Notification notificationDTO `json:"notification"`
	UnreadCount  int64           `json:"unreadCount"`
}

type markAllNotificationsReadData struct {
	UpdatedCount int64 `json:"updatedCount"`
	UnreadCount  int64 `json:"unreadCount"`
}

type wsTicketData struct {
	Ticket           string `json:"ticket"`
	ExpiresInSeconds int32  `json:"expiresInSeconds"`
	WSPath           string `json:"wsPath"`
}

type wsFrame struct {
	Event        string           `json:"event"`
	Notification *notificationDTO `json:"notification,omitempty"`
	UnreadCount  *int64           `json:"unreadCount,omitempty"`
}

type NotificationsHandler struct {
	notifications  notification.Client
	allowedOrigins map[string]bool
	upgrader       websocket.Upgrader
}

func NewNotificationsHandler(notifClient notification.Client, storefrontBaseURL string) *NotificationsHandler {
	allowedOrigins := map[string]bool{
		"http://localhost:5173": true,
		"http://localhost:5174": true,
		"http://127.0.0.1:5173": true,
		"http://127.0.0.1:5174": true,
	}
	if u, err := url.Parse(strings.TrimSpace(storefrontBaseURL)); err == nil && u.Scheme != "" && u.Host != "" {
		allowedOrigins[u.Scheme+"://"+u.Host] = true
	}
	h := &NotificationsHandler{
		notifications:  notifClient,
		allowedOrigins: allowedOrigins,
	}
	h.upgrader = websocket.Upgrader{
		ReadBufferSize:  1024,
		WriteBufferSize: 4096,
		CheckOrigin:     h.isAllowedOrigin,
	}
	return h
}

func (h *NotificationsHandler) isAllowedOrigin(r *http.Request) bool {
	origin := strings.TrimSpace(r.Header.Get("Origin"))
	if origin == "" {
		return true
	}
	if h.allowedOrigins[origin] {
		return true
	}
	u, err := url.Parse(origin)
	if err != nil || u.Host == "" {
		return false
	}
	if strings.EqualFold(u.Host, r.Host) {
		return true
	}
	if fwdHost := strings.TrimSpace(r.Header.Get("X-Forwarded-Host")); fwdHost != "" {
		firstHost := strings.TrimSpace(strings.Split(fwdHost, ",")[0])
		if strings.EqualFold(u.Host, firstHost) {
			return true
		}
	}
	return false
}

func (h *NotificationsHandler) Register(mux *http.ServeMux) {
	mux.Handle("GET /api/v1/notifications", correlateTrace(RequireCaller(http.HandlerFunc(h.listCustomer))))
	mux.Handle("GET /api/v1/notifications/unread-count", correlateTrace(RequireCaller(http.HandlerFunc(h.unreadCountCustomer))))
	mux.Handle("PATCH /api/v1/notifications/{id}/read", correlateTrace(RequireCaller(http.HandlerFunc(h.markReadCustomer))))
	mux.Handle("POST /api/v1/notifications/read-all", correlateTrace(RequireCaller(http.HandlerFunc(h.markAllReadCustomer))))
	mux.Handle("POST /api/v1/notifications/ws-ticket", correlateTrace(RequireCaller(http.HandlerFunc(h.createCustomerWSTicket))))

	mux.Handle("GET /api/v1/admin/notifications", correlateTrace(RequireCaller(http.HandlerFunc(h.listAdmin))))
	mux.Handle("GET /api/v1/admin/notifications/unread-count", correlateTrace(RequireCaller(http.HandlerFunc(h.unreadCountAdmin))))
	mux.Handle("PATCH /api/v1/admin/notifications/{id}/read", correlateTrace(RequireCaller(http.HandlerFunc(h.markReadAdmin))))
	mux.Handle("POST /api/v1/admin/notifications/read-all", correlateTrace(RequireCaller(http.HandlerFunc(h.markAllReadAdmin))))
	mux.Handle("POST /api/v1/admin/notifications/ws-ticket", correlateTrace(RequireCaller(http.HandlerFunc(h.createAdminWSTicket))))

	mux.Handle("GET /api/v1/ws/notifications", correlateTrace(http.HandlerFunc(h.streamWebSocket)))
}

func (h *NotificationsHandler) listCustomer(w http.ResponseWriter, r *http.Request) {
	page, pageSize, err := parseNotificationPagination(r)
	if err != nil {
		writeError(w, r, http.StatusBadRequest, "INVALID_PARAMETER", err.Error(), nil)
		return
	}
	unreadOnly := strings.EqualFold(strings.TrimSpace(r.URL.Query().Get("unreadOnly")), "true")
	after := strings.TrimSpace(r.URL.Query().Get("after"))

	resp, err := h.notifications.ListNotifications(r.Context(), &notificationv1.ListNotificationsRequest{
		UserId:         callerID(r),
		Page:           page,
		PageSize:       pageSize,
		UnreadOnly:     unreadOnly,
		AfterCreatedAt: after,
	})
	if err != nil {
		writeNotificationError(w, r, err)
		return
	}
	writeEnvelope(w, http.StatusOK, notificationPageData{
		Items:       mapNotificationDTOs(resp.GetItems()),
		Page:        resp.GetPage(),
		PageSize:    resp.GetPageSize(),
		TotalItems:  resp.GetTotalItems(),
		TotalPages:  resp.GetTotalPages(),
		UnreadCount: resp.GetUnreadCount(),
	}, "Notifications loaded.")
}

func (h *NotificationsHandler) unreadCountCustomer(w http.ResponseWriter, r *http.Request) {
	resp, err := h.notifications.GetUnreadCount(r.Context(), callerID(r))
	if err != nil {
		writeNotificationError(w, r, err)
		return
	}
	writeEnvelope(w, http.StatusOK, unreadCountData{UnreadCount: resp.GetUnreadCount()}, "Unread count loaded.")
}

func (h *NotificationsHandler) markReadCustomer(w http.ResponseWriter, r *http.Request) {
	id := strings.TrimSpace(r.PathValue("id"))
	if id == "" {
		writeError(w, r, http.StatusBadRequest, "INVALID_PARAMETER", "Notification id is required.", map[string]string{"id": "is required"})
		return
	}
	resp, err := h.notifications.MarkNotificationRead(r.Context(), callerID(r), id)
	if err != nil {
		writeNotificationError(w, r, err)
		return
	}
	writeEnvelope(w, http.StatusOK, markNotificationReadData{
		Notification: mapNotificationDTO(resp.GetNotification()),
		UnreadCount:  resp.GetUnreadCount(),
	}, "Đã đánh dấu thông báo đã đọc.")
}

func (h *NotificationsHandler) markAllReadCustomer(w http.ResponseWriter, r *http.Request) {
	resp, err := h.notifications.MarkAllNotificationsRead(r.Context(), callerID(r))
	if err != nil {
		writeNotificationError(w, r, err)
		return
	}
	writeEnvelope(w, http.StatusOK, markAllNotificationsReadData{
		UpdatedCount: resp.GetUpdatedCount(),
		UnreadCount:  resp.GetUnreadCount(),
	}, "Đã đánh dấu tất cả thông báo là đã đọc.")
}

func (h *NotificationsHandler) createCustomerWSTicket(w http.ResponseWriter, r *http.Request) {
	resp, err := h.notifications.CreateWebSocketTicket(r.Context(), callerID(r), "CUSTOMER")
	if err != nil {
		writeNotificationError(w, r, err)
		return
	}
	writeEnvelope(w, http.StatusOK, wsTicketData{
		Ticket:           resp.GetTicket(),
		ExpiresInSeconds: resp.GetExpiresInSeconds(),
		WSPath:           "/api/v1/ws/notifications",
	}, "WebSocket ticket issued.")
}

func (h *NotificationsHandler) listAdmin(w http.ResponseWriter, r *http.Request) {
	page, pageSize, err := parseNotificationPagination(r)
	if err != nil {
		writeError(w, r, http.StatusBadRequest, "INVALID_PARAMETER", err.Error(), nil)
		return
	}
	unreadOnly := strings.EqualFold(strings.TrimSpace(r.URL.Query().Get("unreadOnly")), "true")
	severity := strings.TrimSpace(r.URL.Query().Get("severity"))
	after := strings.TrimSpace(r.URL.Query().Get("after"))

	resp, err := h.notifications.ListAdminNotifications(r.Context(), &notificationv1.ListAdminNotificationsRequest{
		AdminUserId:    callerID(r),
		Page:           page,
		PageSize:       pageSize,
		UnreadOnly:     unreadOnly,
		Severity:       severity,
		AfterCreatedAt: after,
	})
	if err != nil {
		writeNotificationError(w, r, err)
		return
	}
	writeEnvelope(w, http.StatusOK, notificationPageData{
		Items:       mapNotificationDTOs(resp.GetItems()),
		Page:        resp.GetPage(),
		PageSize:    resp.GetPageSize(),
		TotalItems:  resp.GetTotalItems(),
		TotalPages:  resp.GetTotalPages(),
		UnreadCount: resp.GetUnreadCount(),
	}, "Admin notifications loaded.")
}

func (h *NotificationsHandler) unreadCountAdmin(w http.ResponseWriter, r *http.Request) {
	resp, err := h.notifications.GetAdminUnreadCount(r.Context(), callerID(r))
	if err != nil {
		writeNotificationError(w, r, err)
		return
	}
	writeEnvelope(w, http.StatusOK, unreadCountData{UnreadCount: resp.GetUnreadCount()}, "Admin unread count loaded.")
}

func (h *NotificationsHandler) markReadAdmin(w http.ResponseWriter, r *http.Request) {
	id := strings.TrimSpace(r.PathValue("id"))
	if id == "" {
		writeError(w, r, http.StatusBadRequest, "INVALID_PARAMETER", "Notification id is required.", map[string]string{"id": "is required"})
		return
	}
	resp, err := h.notifications.MarkAdminNotificationRead(r.Context(), callerID(r), id)
	if err != nil {
		writeNotificationError(w, r, err)
		return
	}
	writeEnvelope(w, http.StatusOK, markNotificationReadData{
		Notification: mapNotificationDTO(resp.GetNotification()),
		UnreadCount:  resp.GetUnreadCount(),
	}, "Đã đánh dấu cảnh báo đã đọc.")
}

func (h *NotificationsHandler) markAllReadAdmin(w http.ResponseWriter, r *http.Request) {
	resp, err := h.notifications.MarkAllAdminNotificationsRead(r.Context(), callerID(r))
	if err != nil {
		writeNotificationError(w, r, err)
		return
	}
	writeEnvelope(w, http.StatusOK, markAllNotificationsReadData{
		UpdatedCount: resp.GetUpdatedCount(),
		UnreadCount:  resp.GetUnreadCount(),
	}, "Đã đánh dấu tất cả cảnh báo là đã đọc.")
}

func (h *NotificationsHandler) createAdminWSTicket(w http.ResponseWriter, r *http.Request) {
	resp, err := h.notifications.CreateWebSocketTicket(r.Context(), callerID(r), "ADMIN")
	if err != nil {
		writeNotificationError(w, r, err)
		return
	}
	writeEnvelope(w, http.StatusOK, wsTicketData{
		Ticket:           resp.GetTicket(),
		ExpiresInSeconds: resp.GetExpiresInSeconds(),
		WSPath:           "/api/v1/ws/notifications",
	}, "Admin WebSocket ticket issued.")
}

func (h *NotificationsHandler) streamWebSocket(w http.ResponseWriter, r *http.Request) {
	if !h.isAllowedOrigin(r) {
		writeError(w, r, http.StatusForbidden, "ORIGIN_NOT_ALLOWED", "WebSocket origin is not allowed.", nil)
		return
	}
	ticket := strings.TrimSpace(r.URL.Query().Get("ticket"))
	if ticket == "" {
		writeError(w, r, http.StatusUnauthorized, "INVALID_WS_TICKET", "WebSocket ticket is required.", nil)
		return
	}

	streamCtx, cancel := context.WithCancel(r.Context())
	defer cancel()

	grpcStream, err := h.notifications.StreamNotifications(streamCtx, ticket)
	if err != nil {
		writeNotificationError(w, r, err)
		return
	}

	// Read the initial "connected" event before upgrading so invalid/expired tickets
	// return a clean HTTP 401 JSON error rather than an upgraded then dropped socket.
	firstEvent, err := grpcStream.Recv()
	if err != nil {
		writeNotificationStreamError(w, r, err)
		return
	}

	conn, err := h.upgrader.Upgrade(w, r, nil)
	if err != nil {
		return
	}
	defer func() { _ = conn.Close() }()

	// Client read pump to handle close frames and pong heartbeats cleanly.
	_ = conn.SetReadDeadline(time.Now().Add(75 * time.Second))
	conn.SetPongHandler(func(string) error {
		_ = conn.SetReadDeadline(time.Now().Add(75 * time.Second))
		return nil
	})
	go func() {
		defer cancel()
		for {
			if _, _, readErr := conn.ReadMessage(); readErr != nil {
				return
			}
			_ = conn.SetReadDeadline(time.Now().Add(75 * time.Second))
		}
	}()

	if err := writeWSStreamEvent(conn, firstEvent); err != nil {
		return
	}

	for {
		ev, err := grpcStream.Recv()
		if err != nil {
			if errors.Is(err, io.EOF) || streamCtx.Err() != nil {
				_ = conn.WriteControl(websocket.CloseMessage, websocket.FormatCloseMessage(websocket.CloseNormalClosure, ""), time.Now().Add(2*time.Second))
			}
			return
		}
		if err := writeWSStreamEvent(conn, ev); err != nil {
			return
		}
	}
}

func writeWSStreamEvent(conn *websocket.Conn, ev *notificationv1.StreamNotificationsResponse) error {
	_ = conn.SetWriteDeadline(time.Now().Add(10 * time.Second))
	if ev.GetEvent() == "ping" {
		_ = conn.WriteControl(websocket.PingMessage, []byte("ping"), time.Now().Add(5*time.Second))
		return conn.WriteJSON(wsFrame{Event: "ping"})
	}
	unread := ev.GetUnreadCount()
	frame := wsFrame{
		Event:       ev.GetEvent(),
		UnreadCount: &unread,
	}
	if ev.GetNotification() != nil {
		dto := mapNotificationDTO(ev.GetNotification())
		frame.Notification = &dto
	}
	return conn.WriteJSON(frame)
}

func parseNotificationPagination(r *http.Request) (int32, int32, error) {
	page := int32(1)
	pageSize := int32(20)
	if raw := strings.TrimSpace(r.URL.Query().Get("page")); raw != "" {
		v, err := strconv.Atoi(raw)
		if err != nil || v < 1 {
			return 0, 0, errors.New("page must be a positive integer")
		}
		page = int32(v)
	}
	if raw := strings.TrimSpace(r.URL.Query().Get("pageSize")); raw != "" {
		v, err := strconv.Atoi(raw)
		if err != nil || v < 1 || v > 100 {
			return 0, 0, errors.New("pageSize must be between 1 and 100")
		}
		pageSize = int32(v)
	}
	return page, pageSize, nil
}

func mapNotificationDTOs(items []*notificationv1.NotificationItem) []notificationDTO {
	out := make([]notificationDTO, 0, len(items))
	for _, item := range items {
		out = append(out, mapNotificationDTO(item))
	}
	return out
}

func mapNotificationDTO(item *notificationv1.NotificationItem) notificationDTO {
	if item == nil {
		return notificationDTO{}
	}
	return notificationDTO{
		ID:            item.GetId(),
		Audience:      item.GetAudience(),
		EventType:     item.GetEventType(),
		Severity:      item.GetSeverity(),
		Title:         item.GetTitle(),
		Body:          item.GetBody(),
		ActionURL:     item.GetActionUrl(),
		ReferenceType: item.GetReferenceType(),
		ReferenceID:   item.GetReferenceId(),
		Read:          item.GetRead(),
		ReadAt:        item.GetReadAt(),
		CreatedAt:     item.GetCreatedAt(),
	}
}

func writeNotificationError(w http.ResponseWriter, r *http.Request, err error) {
	switch {
	case errors.Is(err, notification.ErrInvalidArgument):
		writeError(w, r, http.StatusBadRequest, "INVALID_PARAMETER", "Invalid notification request.", nil)
	case errors.Is(err, notification.ErrNotificationNotFound):
		writeError(w, r, http.StatusNotFound, "NOTIFICATION_NOT_FOUND", "Notification not found.", nil)
	case errors.Is(err, notification.ErrPermissionDenied):
		writeError(w, r, http.StatusForbidden, "NOTIFICATION_PERMISSION_DENIED", "You do not have permission to view admin notifications.", nil)
	case errors.Is(err, notification.ErrInvalidWSTicket):
		writeError(w, r, http.StatusUnauthorized, "INVALID_WS_TICKET", "WebSocket ticket is invalid or expired.", nil)
	case errors.Is(err, notification.ErrAuthUnavailable):
		writeError(w, r, http.StatusServiceUnavailable, "AUTHORIZATION_UNAVAILABLE", "Authorization service is temporarily unavailable.", nil)
	default:
		writeError(w, r, http.StatusServiceUnavailable, "NOTIFICATION_UNAVAILABLE", "Notification service is temporarily unavailable.", nil)
	}
}

func writeNotificationStreamError(w http.ResponseWriter, r *http.Request, err error) {
	if st, ok := status.FromError(err); ok && st.Code() == codes.Unauthenticated {
		writeError(w, r, http.StatusUnauthorized, "INVALID_WS_TICKET", "WebSocket ticket is invalid or expired.", nil)
		return
	}
	writeNotificationError(w, r, err)
}
