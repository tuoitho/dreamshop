package notification

import (
	"context"
	"errors"
	"fmt"
	"strings"
	"time"

	notificationv1 "ecommerce.local/contracts/go/notification/v1"
	"google.golang.org/genproto/googleapis/rpc/errdetails"
	"google.golang.org/grpc"
	"google.golang.org/grpc/codes"
	"google.golang.org/grpc/credentials/insecure"
	"google.golang.org/grpc/status"
)

var (
	ErrNotificationNotFound    = errors.New("notification not found")
	ErrPermissionDenied        = errors.New("notification permission denied")
	ErrAuthUnavailable         = errors.New("authorization service unavailable")
	ErrInvalidWSTicket         = errors.New("invalid or expired websocket ticket")
	ErrInvalidArgument         = errors.New("invalid notification request")
	ErrNotificationUnavailable = errors.New("notification service unavailable")
)

type Stream interface {
	Recv() (*notificationv1.StreamNotificationsResponse, error)
}

type Client interface {
	ListNotifications(ctx context.Context, req *notificationv1.ListNotificationsRequest) (*notificationv1.ListNotificationsResponse, error)
	GetUnreadCount(ctx context.Context, userID string) (*notificationv1.GetUnreadCountResponse, error)
	MarkNotificationRead(ctx context.Context, userID, notificationID string) (*notificationv1.MarkNotificationReadResponse, error)
	MarkAllNotificationsRead(ctx context.Context, userID string) (*notificationv1.MarkAllNotificationsReadResponse, error)

	ListAdminNotifications(ctx context.Context, req *notificationv1.ListAdminNotificationsRequest) (*notificationv1.ListAdminNotificationsResponse, error)
	GetAdminUnreadCount(ctx context.Context, adminUserID string) (*notificationv1.GetAdminUnreadCountResponse, error)
	MarkAdminNotificationRead(ctx context.Context, adminUserID, notificationID string) (*notificationv1.MarkAdminNotificationReadResponse, error)
	MarkAllAdminNotificationsRead(ctx context.Context, adminUserID string) (*notificationv1.MarkAllAdminNotificationsReadResponse, error)

	CreateWebSocketTicket(ctx context.Context, userID, channel string) (*notificationv1.CreateWebSocketTicketResponse, error)
	StreamNotifications(ctx context.Context, ticket string) (Stream, error)
}

type client struct {
	conn    *grpc.ClientConn
	svc     notificationv1.NotificationServiceClient
	timeout time.Duration
}

func NewClient(addr string, timeout time.Duration) (*client, error) {
	if strings.TrimSpace(addr) == "" {
		return nil, errors.New("notification gRPC address must not be empty")
	}
	if timeout <= 0 {
		timeout = 3 * time.Second
	}
	conn, err := grpc.NewClient(addr, grpc.WithTransportCredentials(insecure.NewCredentials()))
	if err != nil {
		return nil, fmt.Errorf("create notification gRPC client: %w", err)
	}
	return &client{
		conn:    conn,
		svc:     notificationv1.NewNotificationServiceClient(conn),
		timeout: timeout,
	}, nil
}

func (c *client) Close() error {
	if c.conn == nil {
		return nil
	}
	return c.conn.Close()
}

func (c *client) withTimeout(ctx context.Context) (context.Context, context.CancelFunc) {
	return context.WithTimeout(ctx, c.timeout)
}

func (c *client) ListNotifications(ctx context.Context, req *notificationv1.ListNotificationsRequest) (*notificationv1.ListNotificationsResponse, error) {
	ctx, cancel := c.withTimeout(ctx)
	defer cancel()
	resp, err := c.svc.ListNotifications(ctx, req)
	if err != nil {
		return nil, classifyError(err)
	}
	return resp, nil
}

func (c *client) GetUnreadCount(ctx context.Context, userID string) (*notificationv1.GetUnreadCountResponse, error) {
	ctx, cancel := c.withTimeout(ctx)
	defer cancel()
	resp, err := c.svc.GetUnreadCount(ctx, &notificationv1.GetUnreadCountRequest{UserId: userID})
	if err != nil {
		return nil, classifyError(err)
	}
	return resp, nil
}

func (c *client) MarkNotificationRead(ctx context.Context, userID, notificationID string) (*notificationv1.MarkNotificationReadResponse, error) {
	ctx, cancel := c.withTimeout(ctx)
	defer cancel()
	resp, err := c.svc.MarkNotificationRead(ctx, &notificationv1.MarkNotificationReadRequest{
		UserId:         userID,
		NotificationId: notificationID,
	})
	if err != nil {
		return nil, classifyError(err)
	}
	return resp, nil
}

func (c *client) MarkAllNotificationsRead(ctx context.Context, userID string) (*notificationv1.MarkAllNotificationsReadResponse, error) {
	ctx, cancel := c.withTimeout(ctx)
	defer cancel()
	resp, err := c.svc.MarkAllNotificationsRead(ctx, &notificationv1.MarkAllNotificationsReadRequest{UserId: userID})
	if err != nil {
		return nil, classifyError(err)
	}
	return resp, nil
}

func (c *client) ListAdminNotifications(ctx context.Context, req *notificationv1.ListAdminNotificationsRequest) (*notificationv1.ListAdminNotificationsResponse, error) {
	ctx, cancel := c.withTimeout(ctx)
	defer cancel()
	resp, err := c.svc.ListAdminNotifications(ctx, req)
	if err != nil {
		return nil, classifyError(err)
	}
	return resp, nil
}

func (c *client) GetAdminUnreadCount(ctx context.Context, adminUserID string) (*notificationv1.GetAdminUnreadCountResponse, error) {
	ctx, cancel := c.withTimeout(ctx)
	defer cancel()
	resp, err := c.svc.GetAdminUnreadCount(ctx, &notificationv1.GetAdminUnreadCountRequest{AdminUserId: adminUserID})
	if err != nil {
		return nil, classifyError(err)
	}
	return resp, nil
}

func (c *client) MarkAdminNotificationRead(ctx context.Context, adminUserID, notificationID string) (*notificationv1.MarkAdminNotificationReadResponse, error) {
	ctx, cancel := c.withTimeout(ctx)
	defer cancel()
	resp, err := c.svc.MarkAdminNotificationRead(ctx, &notificationv1.MarkAdminNotificationReadRequest{
		AdminUserId:    adminUserID,
		NotificationId: notificationID,
	})
	if err != nil {
		return nil, classifyError(err)
	}
	return resp, nil
}

func (c *client) MarkAllAdminNotificationsRead(ctx context.Context, adminUserID string) (*notificationv1.MarkAllAdminNotificationsReadResponse, error) {
	ctx, cancel := c.withTimeout(ctx)
	defer cancel()
	resp, err := c.svc.MarkAllAdminNotificationsRead(ctx, &notificationv1.MarkAllAdminNotificationsReadRequest{AdminUserId: adminUserID})
	if err != nil {
		return nil, classifyError(err)
	}
	return resp, nil
}

func (c *client) CreateWebSocketTicket(ctx context.Context, userID, channel string) (*notificationv1.CreateWebSocketTicketResponse, error) {
	ctx, cancel := c.withTimeout(ctx)
	defer cancel()
	resp, err := c.svc.CreateWebSocketTicket(ctx, &notificationv1.CreateWebSocketTicketRequest{
		UserId:  userID,
		Channel: channel,
	})
	if err != nil {
		return nil, classifyError(err)
	}
	return resp, nil
}

func (c *client) StreamNotifications(ctx context.Context, ticket string) (Stream, error) {
	stream, err := c.svc.StreamNotifications(ctx, &notificationv1.StreamNotificationsRequest{Ticket: ticket})
	if err != nil {
		return nil, classifyError(err)
	}
	return stream, nil
}

func classifyError(err error) error {
	st, ok := status.FromError(err)
	if !ok {
		return fmt.Errorf("%w: %v", ErrNotificationUnavailable, err)
	}
	for _, detail := range st.Details() {
		if info, ok := detail.(*errdetails.ErrorInfo); ok {
			switch info.GetReason() {
			case "NOTIFICATION_PERMISSION_DENIED":
				return fmt.Errorf("%w: %v", ErrPermissionDenied, err)
			case "AUTHORIZATION_UNAVAILABLE":
				return fmt.Errorf("%w: %v", ErrAuthUnavailable, err)
			case "NOTIFICATION_NOT_FOUND":
				return fmt.Errorf("%w: %v", ErrNotificationNotFound, err)
			case "INVALID_WS_TICKET":
				return fmt.Errorf("%w: %v", ErrInvalidWSTicket, err)
			case "INVALID_PARAMETER":
				return fmt.Errorf("%w: %v", ErrInvalidArgument, err)
			}
		}
	}
	switch st.Code() {
	case codes.NotFound:
		return fmt.Errorf("%w: %v", ErrNotificationNotFound, err)
	case codes.PermissionDenied:
		return fmt.Errorf("%w: %v", ErrPermissionDenied, err)
	case codes.Unauthenticated:
		return fmt.Errorf("%w: %v", ErrInvalidWSTicket, err)
	case codes.InvalidArgument:
		return fmt.Errorf("%w: %v", ErrInvalidArgument, err)
	default:
		return fmt.Errorf("%w: %v", ErrNotificationUnavailable, err)
	}
}
