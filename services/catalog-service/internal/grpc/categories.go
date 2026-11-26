package grpc

import (
	"context"
	"errors"
	"log/slog"
	"strconv"
	"strings"
	"time"

	"ecommerce.local/catalog-service/internal/domain"
	catalogv1 "ecommerce.local/contracts/go/catalog/v1"
	"google.golang.org/genproto/googleapis/rpc/errdetails"
	"google.golang.org/grpc/codes"
	"google.golang.org/grpc/status"
)

// ListStorefrontCategories returns all visible categories ordered for storefront navigation and filters.
func (s *Server) ListStorefrontCategories(ctx context.Context, _ *catalogv1.ListStorefrontCategoriesRequest) (*catalogv1.ListStorefrontCategoriesResponse, error) {
	if s.categoryRepo == nil {
		return nil, status.Error(codes.Unimplemented, "category repository is not configured")
	}

	items, err := s.categoryRepo.ListStorefrontCategories(ctx)
	if err != nil {
		return nil, status.Errorf(codes.Internal, "list storefront categories: %v", err)
	}

	out := &catalogv1.ListStorefrontCategoriesResponse{
		Items: make([]*catalogv1.Category, 0, len(items)),
	}
	for _, cat := range items {
		out.Items = append(out.Items, categoryToProto(cat))
	}
	return out, nil
}

// ListAdminCategories returns all categories (active and hidden) with product counts
// for operators holding category.view, product.view, or inventory.view.
func (s *Server) ListAdminCategories(ctx context.Context, req *catalogv1.ListAdminCategoriesRequest) (*catalogv1.ListAdminCategoriesResponse, error) {
	if err := s.authorizeCategoryAny(ctx, req.GetUserId(), categoryViewPermission, productViewPermission, inventoryViewPermission); err != nil {
		return nil, err
	}
	if s.categoryRepo == nil {
		return nil, status.Error(codes.Unimplemented, "category repository is not configured")
	}

	res, err := s.categoryRepo.ListAdminCategories(ctx, domain.AdminCategoryFilter{
		Query:  req.GetQuery(),
		Status: req.GetStatus(),
	})
	if err != nil {
		return nil, status.Errorf(codes.Internal, "list admin categories: %v", err)
	}

	out := &catalogv1.ListAdminCategoriesResponse{
		Items:       make([]*catalogv1.Category, 0, len(res.Items)),
		ActiveCount: res.ActiveCount,
		HiddenCount: res.HiddenCount,
	}
	for _, cat := range res.Items {
		out.Items = append(out.Items, categoryToProto(cat))
	}
	return out, nil
}

// CreateCategory validates, authorizes category.create, and inserts a new category.
func (s *Server) CreateCategory(ctx context.Context, req *catalogv1.CreateCategoryRequest) (*catalogv1.CreateCategoryResponse, error) {
	if strings.TrimSpace(req.GetUserId()) == "" {
		return nil, status.Error(codes.InvalidArgument, "user_id is required")
	}
	prepared, err := domain.ValidateAndPrepareCategoryCreate(&domain.Category{
		ID:          req.GetId(),
		Name:        req.GetName(),
		Emoji:       req.GetEmoji(),
		Description: req.GetDescription(),
		SortOrder:   req.GetSortOrder(),
		IsActive:    req.GetIsActive(),
	})
	if err != nil {
		return nil, status.Error(codes.InvalidArgument, err.Error())
	}

	if err := s.authorizeCategory(ctx, req.GetUserId(), categoryCreatePermission); err != nil {
		return nil, err
	}
	if s.categoryRepo == nil {
		return nil, status.Error(codes.Unimplemented, "category repository is not configured")
	}

	created, err := s.categoryRepo.CreateCategory(ctx, prepared)
	if err != nil {
		if errors.Is(err, domain.ErrCategoryExists) {
			return nil, statusWithReason(codes.AlreadyExists, "category id already exists", reasonCategoryExists)
		}
		return nil, status.Errorf(codes.Internal, "create category: %v", err)
	}
	return &catalogv1.CreateCategoryResponse{Category: categoryToProto(created)}, nil
}

// UpdateCategory validates, authorizes category.update, and updates an existing category.
func (s *Server) UpdateCategory(ctx context.Context, req *catalogv1.UpdateCategoryRequest) (*catalogv1.UpdateCategoryResponse, error) {
	if strings.TrimSpace(req.GetUserId()) == "" {
		return nil, status.Error(codes.InvalidArgument, "user_id is required")
	}
	prepared, err := domain.ValidateAndPrepareCategoryUpdate(&domain.Category{
		ID:          req.GetId(),
		Name:        req.GetName(),
		Emoji:       req.GetEmoji(),
		Description: req.GetDescription(),
		SortOrder:   req.GetSortOrder(),
		IsActive:    req.GetIsActive(),
	})
	if err != nil {
		return nil, status.Error(codes.InvalidArgument, err.Error())
	}

	if err := s.authorizeCategory(ctx, req.GetUserId(), categoryUpdatePermission); err != nil {
		return nil, err
	}
	if s.categoryRepo == nil {
		return nil, status.Error(codes.Unimplemented, "category repository is not configured")
	}

	updated, err := s.categoryRepo.UpdateCategory(ctx, prepared)
	if err != nil {
		if errors.Is(err, domain.ErrCategoryNotFound) {
			return nil, categoryNotFoundError(prepared.ID)
		}
		return nil, status.Errorf(codes.Internal, "update category %q: %v", prepared.ID, err)
	}
	return &catalogv1.UpdateCategoryResponse{Category: categoryToProto(updated)}, nil
}

// DeleteCategory authorizes category.delete and removes an unreferenced category.
func (s *Server) DeleteCategory(ctx context.Context, req *catalogv1.DeleteCategoryRequest) (*catalogv1.DeleteCategoryResponse, error) {
	id := strings.TrimSpace(req.GetId())
	if id == "" {
		return nil, status.Error(codes.InvalidArgument, "id is required")
	}
	if err := s.authorizeCategory(ctx, req.GetUserId(), categoryDeletePermission); err != nil {
		return nil, err
	}
	if s.categoryRepo == nil {
		return nil, status.Error(codes.Unimplemented, "category repository is not configured")
	}

	if err := s.categoryRepo.DeleteCategory(ctx, id); err != nil {
		if errors.Is(err, domain.ErrCategoryNotFound) {
			return nil, categoryNotFoundError(id)
		}
		var inUse *domain.CategoryInUseError
		if errors.As(err, &inUse) {
			return nil, categoryInUseError(id, inUse.ProductCount)
		}
		if errors.Is(err, domain.ErrCategoryInUse) {
			return nil, categoryInUseError(id, 1)
		}
		return nil, status.Errorf(codes.Internal, "delete category %q: %v", id, err)
	}
	return &catalogv1.DeleteCategoryResponse{Id: id}, nil
}

func (s *Server) authorizeCategory(ctx context.Context, rawUserID, permission string) error {
	userID := strings.TrimSpace(rawUserID)
	if userID == "" {
		return status.Error(codes.InvalidArgument, "user_id is required")
	}
	if s.authorization == nil {
		return statusWithReason(codes.Unavailable, "authorization service is unavailable", reasonAuthorizationUnavailable)
	}
	authorizationCtx, traceID := withAuthorizationTrace(ctx)
	allowed, err := s.authorization.CheckPermission(authorizationCtx, userID, permission)
	if err != nil {
		if ctx.Err() != nil {
			return status.FromContextError(ctx.Err()).Err()
		}
		slog.WarnContext(ctx, "catalog category authorization unavailable", "user_id", userID,
			"permission", permission, "trace_id", traceID)
		return statusWithReason(codes.Unavailable, "authorization service is unavailable", reasonAuthorizationUnavailable)
	}
	if !allowed {
		return statusWithReason(codes.PermissionDenied, "category permission denied", reasonCategoryPermissionDenied)
	}
	return nil
}

func (s *Server) authorizeCategoryAny(ctx context.Context, rawUserID string, permissions ...string) error {
	userID := strings.TrimSpace(rawUserID)
	if userID == "" {
		return status.Error(codes.InvalidArgument, "user_id is required")
	}
	if s.authorization == nil {
		return statusWithReason(codes.Unavailable, "authorization service is unavailable", reasonAuthorizationUnavailable)
	}
	authorizationCtx, traceID := withAuthorizationTrace(ctx)

	if batchAuth, ok := s.authorization.(batchAuthorizationClient); ok {
		allowed, err := batchAuth.CheckAnyPermission(authorizationCtx, userID, permissions...)
		if err != nil {
			if ctx.Err() != nil {
				return status.FromContextError(ctx.Err()).Err()
			}
			slog.WarnContext(ctx, "catalog category batch authorization unavailable", "user_id", userID, "trace_id", traceID)
			return statusWithReason(codes.Unavailable, "authorization service is unavailable", reasonAuthorizationUnavailable)
		}
		if !allowed {
			return statusWithReason(codes.PermissionDenied, "category permission denied", reasonCategoryPermissionDenied)
		}
		return nil
	}

	for _, perm := range permissions {
		allowed, err := s.authorization.CheckPermission(authorizationCtx, userID, perm)
		if err != nil {
			if ctx.Err() != nil {
				return status.FromContextError(ctx.Err()).Err()
			}
			slog.WarnContext(ctx, "catalog category authorization unavailable", "user_id", userID, "permission", perm, "trace_id", traceID)
			return statusWithReason(codes.Unavailable, "authorization service is unavailable", reasonAuthorizationUnavailable)
		}
		if allowed {
			return nil
		}
	}
	return statusWithReason(codes.PermissionDenied, "category permission denied", reasonCategoryPermissionDenied)
}

func categoryToProto(c *domain.Category) *catalogv1.Category {
	var createdAt, updatedAt string
	if !c.CreatedAt.IsZero() {
		createdAt = c.CreatedAt.UTC().Format(time.RFC3339)
	}
	if !c.UpdatedAt.IsZero() {
		updatedAt = c.UpdatedAt.UTC().Format(time.RFC3339)
	}
	return &catalogv1.Category{
		Id:                 c.ID,
		Name:               c.Name,
		Emoji:              c.Emoji,
		Description:        c.Description,
		SortOrder:          c.SortOrder,
		IsActive:           c.IsActive,
		ActiveProductCount: c.ActiveProductCount,
		TotalProductCount:  c.TotalProductCount,
		CreatedAt:          createdAt,
		UpdatedAt:          updatedAt,
	}
}

func categoryNotFoundError(id string) error {
	st := status.New(codes.NotFound, "category not found")
	st, err := st.WithDetails(&errdetails.ErrorInfo{
		Reason: reasonCategoryNotFound,
		Domain: errorDomain,
		Metadata: map[string]string{
			"category_id": id,
		},
	})
	if err != nil {
		return status.New(codes.NotFound, "category not found").Err()
	}
	return st.Err()
}

func categoryInUseError(id string, productCount int64) error {
	st := status.New(codes.FailedPrecondition, "category is referenced by existing products")
	st, err := st.WithDetails(&errdetails.ErrorInfo{
		Reason: reasonCategoryInUse,
		Domain: errorDomain,
		Metadata: map[string]string{
			"category_id":   id,
			"product_count": strconv.FormatInt(productCount, 10),
		},
	})
	if err != nil {
		return status.New(codes.FailedPrecondition, "category is referenced by existing products").Err()
	}
	return st.Err()
}
