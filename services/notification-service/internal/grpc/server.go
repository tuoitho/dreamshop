package grpc

import (
	"context"
	"errors"
	"strings"
	"time"

	notificationv1 "ecommerce.local/contracts/go/notification/v1"
	"ecommerce.local/notification-service/internal/domain"
	"ecommerce.local/notification-service/internal/identity"
	"ecommerce.local/notification-service/internal/realtime"
	"google.golang.org/genproto/googleapis/rpc/errdetails"
	"google.golang.org/grpc/codes"
	"google.golang.org/grpc/status"
)

type Repository interface {
	ListCustomerNotifications(ctx context.Context, filter domain.ListFilter) (*domain.ListResult, error)
	GetCustomerUnreadCount(ctx context.Context, userID string) (int64, error)
	MarkCustomerNotificationRead(ctx context.Context, userID, notificationID string) (*domain.Notification, int64, error)
	MarkAllCustomerNotificationsRead(ctx context.Context, userID string) (int64, int64, error)

	ListAdminNotifications(ctx context.Context, filter domain.ListFilter) (*domain.ListResult, error)
	GetAdminUnreadCount(ctx context.Context, adminUserID string) (int64, error)
	MarkAdminNotificationRead(ctx context.Context, adminUserID, notificationID string) (*domain.Notification, int64, error)
	MarkAllAdminNotificationsRead(ctx context.Context, adminUserID string) (int64, int64, error)
}

type Server struct {
	notificationv1.UnimplementedNotificationServiceServer
	repo              Repository
	identityClient    identity.Client
	hub               *realtime.Hub
	heartbeatInterval time.Duration
}

func NewServer(repo Repository, identityClient identity.Client, hub *realtime.Hub) *Server {
	return &Server{
		repo:              repo,
		identityClient:    identityClient,
		hub:               hub,
		heartbeatInterval: 25 * time.Second,
	}
}

func (s *Server) SetHeartbeatInterval(d time.Duration) {
	if d > 0 {
		s.heartbeatInterval = d
	}
}

func (s *Server) ListNotifications(ctx context.Context, req *notificationv1.ListNotificationsRequest) (*notificationv1.ListNotificationsResponse, error) {
	userID := strings.TrimSpace(req.GetUserId())
	if userID == "" {
		return nil, grpcError(codes.InvalidArgument, "INVALID_PARAMETER", "user_id is required")
	}
	after, err := parseOptionalTime(req.GetAfterCreatedAt())
	if err != nil {
		return nil, grpcError(codes.InvalidArgument, "INVALID_PARAMETER", "after_created_at must be RFC3339")
	}
	result, err := s.repo.ListCustomerNotifications(ctx, domain.ListFilter{
		UserID:         userID,
		Page:           req.GetPage(),
		PageSize:       req.GetPageSize(),
		UnreadOnly:     req.GetUnreadOnly(),
		AfterCreatedAt: after,
	})
	if err != nil {
		return nil, mapError(err)
	}
	return &notificationv1.ListNotificationsResponse{
		Items:       toProtoItems(result.Items),
		Page:        result.Page,
		PageSize:    result.PageSize,
		TotalItems:  result.TotalItems,
		TotalPages:  result.TotalPages,
		UnreadCount: result.UnreadCount,
	}, nil
}

func (s *Server) GetUnreadCount(ctx context.Context, req *notificationv1.GetUnreadCountRequest) (*notificationv1.GetUnreadCountResponse, error) {
	userID := strings.TrimSpace(req.GetUserId())
	if userID == "" {
		return nil, grpcError(codes.InvalidArgument, "INVALID_PARAMETER", "user_id is required")
	}
	count, err := s.repo.GetCustomerUnreadCount(ctx, userID)
	if err != nil {
		return nil, mapError(err)
	}
	return &notificationv1.GetUnreadCountResponse{UnreadCount: count}, nil
}

func (s *Server) MarkNotificationRead(ctx context.Context, req *notificationv1.MarkNotificationReadRequest) (*notificationv1.MarkNotificationReadResponse, error) {
	userID := strings.TrimSpace(req.GetUserId())
	notifID := strings.TrimSpace(req.GetNotificationId())
	if userID == "" || notifID == "" {
		return nil, grpcError(codes.InvalidArgument, "INVALID_PARAMETER", "user_id and notification_id are required")
	}
	notif, unread, err := s.repo.MarkCustomerNotificationRead(ctx, userID, notifID)
	if err != nil {
		return nil, mapError(err)
	}
	return &notificationv1.MarkNotificationReadResponse{
		Notification: toProtoItem(notif),
		UnreadCount:  unread,
	}, nil
}

func (s *Server) MarkAllNotificationsRead(ctx context.Context, req *notificationv1.MarkAllNotificationsReadRequest) (*notificationv1.MarkAllNotificationsReadResponse, error) {
	userID := strings.TrimSpace(req.GetUserId())
	if userID == "" {
		return nil, grpcError(codes.InvalidArgument, "INVALID_PARAMETER", "user_id is required")
	}
	updated, unread, err := s.repo.MarkAllCustomerNotificationsRead(ctx, userID)
	if err != nil {
		return nil, mapError(err)
	}
	return &notificationv1.MarkAllNotificationsReadResponse{
		UpdatedCount: updated,
		UnreadCount:  unread,
	}, nil
}

func (s *Server) ListAdminNotifications(ctx context.Context, req *notificationv1.ListAdminNotificationsRequest) (*notificationv1.ListAdminNotificationsResponse, error) {
	adminID := strings.TrimSpace(req.GetAdminUserId())
	if err := s.requireAdminPermission(ctx, adminID); err != nil {
		return nil, err
	}
	after, err := parseOptionalTime(req.GetAfterCreatedAt())
	if err != nil {
		return nil, grpcError(codes.InvalidArgument, "INVALID_PARAMETER", "after_created_at must be RFC3339")
	}
	result, err := s.repo.ListAdminNotifications(ctx, domain.ListFilter{
		UserID:         adminID,
		Page:           req.GetPage(),
		PageSize:       req.GetPageSize(),
		UnreadOnly:     req.GetUnreadOnly(),
		Severity:       req.GetSeverity(),
		AfterCreatedAt: after,
	})
	if err != nil {
		return nil, mapError(err)
	}
	return &notificationv1.ListAdminNotificationsResponse{
		Items:       toProtoItems(result.Items),
		Page:        result.Page,
		PageSize:    result.PageSize,
		TotalItems:  result.TotalItems,
		TotalPages:  result.TotalPages,
		UnreadCount: result.UnreadCount,
	}, nil
}

func (s *Server) GetAdminUnreadCount(ctx context.Context, req *notificationv1.GetAdminUnreadCountRequest) (*notificationv1.GetAdminUnreadCountResponse, error) {
	adminID := strings.TrimSpace(req.GetAdminUserId())
	if err := s.requireAdminPermission(ctx, adminID); err != nil {
		return nil, err
	}
	count, err := s.repo.GetAdminUnreadCount(ctx, adminID)
	if err != nil {
		return nil, mapError(err)
	}
	return &notificationv1.GetAdminUnreadCountResponse{UnreadCount: count}, nil
}

func (s *Server) MarkAdminNotificationRead(ctx context.Context, req *notificationv1.MarkAdminNotificationReadRequest) (*notificationv1.MarkAdminNotificationReadResponse, error) {
	adminID := strings.TrimSpace(req.GetAdminUserId())
	notifID := strings.TrimSpace(req.GetNotificationId())
	if notifID == "" {
		return nil, grpcError(codes.InvalidArgument, "INVALID_PARAMETER", "notification_id is required")
	}
	if err := s.requireAdminPermission(ctx, adminID); err != nil {
		return nil, err
	}
	notif, unread, err := s.repo.MarkAdminNotificationRead(ctx, adminID, notifID)
	if err != nil {
		return nil, mapError(err)
	}
	return &notificationv1.MarkAdminNotificationReadResponse{
		Notification: toProtoItem(notif),
		UnreadCount:  unread,
	}, nil
}

func (s *Server) MarkAllAdminNotificationsRead(ctx context.Context, req *notificationv1.MarkAllAdminNotificationsReadRequest) (*notificationv1.MarkAllAdminNotificationsReadResponse, error) {
	adminID := strings.TrimSpace(req.GetAdminUserId())
	if err := s.requireAdminPermission(ctx, adminID); err != nil {
		return nil, err
	}
	updated, unread, err := s.repo.MarkAllAdminNotificationsRead(ctx, adminID)
	if err != nil {
		return nil, mapError(err)
	}
	return &notificationv1.MarkAllAdminNotificationsReadResponse{
		UpdatedCount: updated,
		UnreadCount:  unread,
	}, nil
}

func (s *Server) CreateWebSocketTicket(ctx context.Context, req *notificationv1.CreateWebSocketTicketRequest) (*notificationv1.CreateWebSocketTicketResponse, error) {
	userID := strings.TrimSpace(req.GetUserId())
	channel := strings.ToUpper(strings.TrimSpace(req.GetChannel()))
	if userID == "" {
		return nil, grpcError(codes.InvalidArgument, "INVALID_PARAMETER", "user_id is required")
	}
	if channel == "" {
		channel = domain.AudienceCustomer
	}
	if channel != domain.AudienceCustomer && channel != domain.AudienceAdmin {
		return nil, grpcError(codes.InvalidArgument, "INVALID_PARAMETER", "channel must be CUSTOMER or ADMIN")
	}
	if channel == domain.AudienceAdmin {
		if err := s.requireAdminPermission(ctx, userID); err != nil {
			return nil, err
		}
	}
	ticket, err := s.hub.IssueTicket(ctx, userID, channel)
	if err != nil {
		return nil, mapError(err)
	}
	return &notificationv1.CreateWebSocketTicketResponse{
		Ticket:           ticket,
		ExpiresInSeconds: s.hub.TicketTTLSeconds(),
	}, nil
}

func (s *Server) StreamNotifications(req *notificationv1.StreamNotificationsRequest, stream notificationv1.NotificationService_StreamNotificationsServer) error {
	ctx := stream.Context()
	payload, err := s.hub.ConsumeTicket(ctx, req.GetTicket())
	if err != nil {
		return mapError(err)
	}

	unreadCount := int64(0)
	if payload.Channel == domain.AudienceAdmin {
		if c, err := s.repo.GetAdminUnreadCount(ctx, payload.UserID); err == nil {
			unreadCount = c
		}
	} else {
		if c, err := s.repo.GetCustomerUnreadCount(ctx, payload.UserID); err == nil {
			unreadCount = c
		}
	}

	if err := stream.Send(&notificationv1.StreamNotificationsResponse{
		Event:       "connected",
		UnreadCount: unreadCount,
	}); err != nil {
		return err
	}

	ch, unsubscribe := s.hub.Subscribe(payload.Channel, payload.UserID)
	defer unsubscribe()

	ticker := time.NewTicker(s.heartbeatInterval)
	defer ticker.Stop()

	for {
		select {
		case <-ctx.Done():
			return nil
		case <-ticker.C:
			if err := stream.Send(&notificationv1.StreamNotificationsResponse{
				Event: "ping",
			}); err != nil {
				return err
			}
		case notif, ok := <-ch:
			if !ok {
				return nil
			}
			var count int64
			if payload.Channel == domain.AudienceAdmin {
				if c, err := s.repo.GetAdminUnreadCount(ctx, payload.UserID); err == nil {
					count = c
				}
			} else {
				if c, err := s.repo.GetCustomerUnreadCount(ctx, payload.UserID); err == nil {
					count = c
				}
			}
			if err := stream.Send(&notificationv1.StreamNotificationsResponse{
				Event:        "notification",
				Notification: toProtoItem(notif),
				UnreadCount:  count,
			}); err != nil {
				return err
			}
		}
	}
}

func (s *Server) requireAdminPermission(ctx context.Context, adminID string) error {
	if adminID == "" {
		return grpcError(codes.InvalidArgument, "INVALID_PARAMETER", "admin_user_id is required")
	}
	if s.identityClient == nil {
		return grpcError(codes.Unavailable, "AUTHORIZATION_UNAVAILABLE", "authorization service is unavailable")
	}
	allowed, err := s.identityClient.CheckPermission(ctx, adminID, domain.AdminNotificationViewPermission)
	if err != nil {
		return mapError(err)
	}
	if !allowed {
		return grpcError(codes.PermissionDenied, "NOTIFICATION_PERMISSION_DENIED", "missing notification.admin.view permission")
	}
	return nil
}

func toProtoItems(items []*domain.Notification) []*notificationv1.NotificationItem {
	out := make([]*notificationv1.NotificationItem, 0, len(items))
	for _, n := range items {
		out = append(out, toProtoItem(n))
	}
	return out
}

func toProtoItem(n *domain.Notification) *notificationv1.NotificationItem {
	if n == nil {
		return nil
	}
	readAt := ""
	if n.ReadAt != nil {
		readAt = n.ReadAt.UTC().Format(time.RFC3339Nano)
	}
	return &notificationv1.NotificationItem{
		Id:            n.ID,
		Audience:      n.Audience,
		EventType:     n.EventType,
		Severity:      n.Severity,
		Title:         n.Title,
		Body:          n.Body,
		ActionUrl:     n.ActionURL,
		ReferenceType: n.ReferenceType,
		ReferenceId:   n.ReferenceID,
		Read:          n.Read,
		ReadAt:        readAt,
		CreatedAt:     n.CreatedAt.UTC().Format(time.RFC3339Nano),
	}
}

func parseOptionalTime(raw string) (*time.Time, error) {
	clean := strings.TrimSpace(raw)
	if clean == "" {
		return nil, nil
	}
	if t, err := time.Parse(time.RFC3339Nano, clean); err == nil {
		utc := t.UTC()
		return &utc, nil
	}
	t, err := time.Parse(time.RFC3339, clean)
	if err != nil {
		return nil, err
	}
	utc := t.UTC()
	return &utc, nil
}

func mapError(err error) error {
	var valErr *domain.ValidationError
	if errors.As(err, &valErr) {
		return grpcError(codes.InvalidArgument, "INVALID_PARAMETER", valErr.Error())
	}
	switch {
	case errors.Is(err, domain.ErrNotificationNotFound):
		return grpcError(codes.NotFound, "NOTIFICATION_NOT_FOUND", "notification not found")
	case errors.Is(err, domain.ErrPermissionDenied):
		return grpcError(codes.PermissionDenied, "NOTIFICATION_PERMISSION_DENIED", "permission denied")
	case errors.Is(err, domain.ErrAuthUnavailable):
		return grpcError(codes.Unavailable, "AUTHORIZATION_UNAVAILABLE", "authorization service unavailable")
	case errors.Is(err, domain.ErrInvalidTicket):
		return grpcError(codes.Unauthenticated, "INVALID_WS_TICKET", "websocket ticket is invalid or expired")
	default:
		return grpcError(codes.Internal, "INTERNAL_ERROR", "internal notification error")
	}
}

func grpcError(code codes.Code, reason, msg string) error {
	st := status.New(code, msg)
	detailed, err := st.WithDetails(&errdetails.ErrorInfo{
		Reason: reason,
		Domain: "notification.ecommerce.local",
	})
	if err != nil {
		return st.Err()
	}
	return detailed.Err()
}
