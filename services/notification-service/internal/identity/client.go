package identity

import (
	"context"
	"errors"
	"fmt"
	"strings"
	"time"

	identityv1 "ecommerce.local/contracts/go/identity/v1"
	"ecommerce.local/notification-service/internal/domain"
	"google.golang.org/grpc"
	"google.golang.org/grpc/codes"
	"google.golang.org/grpc/credentials/insecure"
	"google.golang.org/grpc/metadata"
	"google.golang.org/grpc/status"
)

type UserProfile struct {
	UserID   string
	Email    string
	FullName string
}

type Client interface {
	CheckPermission(ctx context.Context, userID, permission string) (bool, error)
	GetUser(ctx context.Context, userID string) (*UserProfile, error)
	Close() error
}

type grpcClient struct {
	conn     *grpc.ClientConn
	authSvc  identityv1.AuthorizationServiceClient
	identSvc identityv1.IdentityServiceClient
	timeout  time.Duration
}

func NewClient(addr string, timeout time.Duration) (Client, error) {
	if strings.TrimSpace(addr) == "" {
		return nil, errors.New("identity gRPC address is required")
	}
	if timeout <= 0 {
		timeout = 500 * time.Millisecond
	}
	conn, err := grpc.NewClient(addr, grpc.WithTransportCredentials(insecure.NewCredentials()))
	if err != nil {
		return nil, fmt.Errorf("create identity gRPC client: %w", err)
	}
	return &grpcClient{
		conn:     conn,
		authSvc:  identityv1.NewAuthorizationServiceClient(conn),
		identSvc: identityv1.NewIdentityServiceClient(conn),
		timeout:  timeout,
	}, nil
}

func (c *grpcClient) CheckPermission(ctx context.Context, userID, permission string) (bool, error) {
	callCtx, cancel := context.WithTimeout(forwardTraceMetadata(ctx), c.timeout)
	defer cancel()

	resp, err := c.authSvc.CheckPermission(callCtx, &identityv1.CheckPermissionRequest{
		UserId:     strings.TrimSpace(userID),
		Permission: strings.TrimSpace(permission),
	})
	if err != nil {
		code := status.Code(err)
		if code == codes.InvalidArgument {
			return false, &domain.ValidationError{Field: "user_id", Message: "must be a valid UUID"}
		}
		return false, fmt.Errorf("%w: %v", domain.ErrAuthUnavailable, err)
	}
	return resp.GetAllowed(), nil
}

func (c *grpcClient) GetUser(ctx context.Context, userID string) (*UserProfile, error) {
	callCtx, cancel := context.WithTimeout(forwardTraceMetadata(ctx), c.timeout)
	defer cancel()

	resp, err := c.identSvc.GetUser(callCtx, &identityv1.GetUserRequest{
		UserId: strings.TrimSpace(userID),
	})
	if err != nil {
		if status.Code(err) == codes.NotFound {
			return nil, nil
		}
		return nil, fmt.Errorf("identity getUser %q: %w", userID, err)
	}
	return &UserProfile{
		UserID:   resp.GetUserId(),
		Email:    resp.GetEmail(),
		FullName: resp.GetFullName(),
	}, nil
}

func (c *grpcClient) Close() error {
	if c.conn == nil {
		return nil
	}
	return c.conn.Close()
}

func forwardTraceMetadata(ctx context.Context) context.Context {
	if md, ok := metadata.FromIncomingContext(ctx); ok {
		if vals := md.Get("x-trace-id"); len(vals) > 0 && vals[0] != "" {
			return metadata.AppendToOutgoingContext(ctx, "x-trace-id", vals[0])
		}
	}
	return ctx
}
