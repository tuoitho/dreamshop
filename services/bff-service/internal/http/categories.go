package http

import (
	"errors"
	"net/http"
	"strings"

	"ecommerce.local/bff-service/internal/catalog"
	catalogv1 "ecommerce.local/contracts/go/catalog/v1"
	"google.golang.org/grpc/codes"
	"google.golang.org/grpc/status"
)

type storefrontCategory struct {
	ID                 string `json:"id"`
	Name               string `json:"name"`
	Emoji              string `json:"emoji"`
	Description        string `json:"description"`
	SortOrder          int32  `json:"sortOrder"`
	ActiveProductCount int64  `json:"activeProductCount"`
}

type storefrontCategoriesData struct {
	Items []storefrontCategory `json:"items"`
}

type adminCategory struct {
	ID                 string `json:"id"`
	Name               string `json:"name"`
	Emoji              string `json:"emoji"`
	Description        string `json:"description"`
	SortOrder          int32  `json:"sortOrder"`
	IsActive           bool   `json:"isActive"`
	ActiveProductCount int64  `json:"activeProductCount"`
	TotalProductCount  int64  `json:"totalProductCount"`
	CreatedAt          string `json:"createdAt"`
	UpdatedAt          string `json:"updatedAt"`
}

type adminCategoriesData struct {
	Items       []adminCategory `json:"items"`
	ActiveCount int64           `json:"activeCount"`
	HiddenCount int64           `json:"hiddenCount"`
}

type adminCategoryMutationRequest struct {
	ID          string `json:"id,omitempty"`
	Name        string `json:"name"`
	Emoji       string `json:"emoji"`
	Description string `json:"description"`
	SortOrder   int32  `json:"sortOrder"`
	IsActive    *bool  `json:"isActive"`
}

type deleteCategoryData struct {
	ID string `json:"id"`
}

// CategoriesHandler serves public storefront category listing routes.
type CategoriesHandler struct {
	catalog catalog.Client
}

func NewCategoriesHandler(client catalog.Client) *CategoriesHandler {
	return &CategoriesHandler{catalog: client}
}

func (h *CategoriesHandler) Register(mux *http.ServeMux) {
	mux.Handle("GET /api/v1/storefront/categories", correlateTrace(http.HandlerFunc(h.listStorefront)))
}

func (h *CategoriesHandler) listStorefront(w http.ResponseWriter, r *http.Request) {
	resp, err := h.catalog.ListStorefrontCategories(r.Context())
	if err != nil {
		writeError(w, r, http.StatusBadGateway, "CATALOG_UNAVAILABLE", "Catalog service is unavailable.", nil)
		return
	}

	items := make([]storefrontCategory, 0, len(resp.GetItems()))
	for _, cat := range resp.GetItems() {
		items = append(items, storefrontCategory{
			ID:                 cat.GetId(),
			Name:               cat.GetName(),
			Emoji:              cat.GetEmoji(),
			Description:        cat.GetDescription(),
			SortOrder:          cat.GetSortOrder(),
			ActiveProductCount: cat.GetActiveProductCount(),
		})
	}
	writeEnvelope(w, http.StatusOK, storefrontCategoriesData{Items: items}, "Categories retrieved.")
}

// AdminCategoriesHandler serves protected administrative category CRUD routes.
type AdminCategoriesHandler struct {
	catalog catalog.Client
}

func NewAdminCategoriesHandler(client catalog.Client) *AdminCategoriesHandler {
	return &AdminCategoriesHandler{catalog: client}
}

func (h *AdminCategoriesHandler) Register(mux *http.ServeMux) {
	mux.Handle("GET /api/v1/admin/categories", correlateTrace(RequireCaller(http.HandlerFunc(h.list))))
	mux.Handle("POST /api/v1/admin/categories", correlateTrace(RequireCaller(http.HandlerFunc(h.create))))
	mux.Handle("PUT /api/v1/admin/categories/{id}", correlateTrace(RequireCaller(http.HandlerFunc(h.update))))
	mux.Handle("DELETE /api/v1/admin/categories/{id}", correlateTrace(RequireCaller(http.HandlerFunc(h.delete))))
}

func (h *AdminCategoriesHandler) list(w http.ResponseWriter, r *http.Request) {
	q := r.URL.Query()
	resp, err := h.catalog.ListAdminCategories(r.Context(), &catalogv1.ListAdminCategoriesRequest{
		UserId: callerID(r),
		Query:  strings.TrimSpace(q.Get("q")),
		Status: strings.TrimSpace(q.Get("status")),
	})
	if err != nil {
		h.writeError(w, r, err, "You do not have permission to view categories.")
		return
	}

	items := make([]adminCategory, 0, len(resp.GetItems()))
	for _, cat := range resp.GetItems() {
		items = append(items, toAdminCategory(cat))
	}
	writeEnvelope(w, http.StatusOK, adminCategoriesData{
		Items:       items,
		ActiveCount: resp.GetActiveCount(),
		HiddenCount: resp.GetHiddenCount(),
	}, "Admin categories retrieved.")
}

func (h *AdminCategoriesHandler) create(w http.ResponseWriter, r *http.Request) {
	var input adminCategoryMutationRequest
	if err := decodeJSON(r, &input); err != nil {
		writeError(w, r, http.StatusBadRequest, "INVALID_REQUEST", "Invalid request body.", nil)
		return
	}
	isActive := true
	if input.IsActive != nil {
		isActive = *input.IsActive
	}

	cat, err := h.catalog.CreateCategory(r.Context(), &catalogv1.CreateCategoryRequest{
		UserId:      callerID(r),
		Id:          input.ID,
		Name:        input.Name,
		Emoji:       input.Emoji,
		Description: input.Description,
		SortOrder:   input.SortOrder,
		IsActive:    isActive,
	})
	if err != nil {
		h.writeError(w, r, err, "You do not have permission to create categories.")
		return
	}
	writeEnvelope(w, http.StatusCreated, toAdminCategory(cat), "Category created.")
}

func (h *AdminCategoriesHandler) update(w http.ResponseWriter, r *http.Request) {
	id := strings.TrimSpace(r.PathValue("id"))
	var input adminCategoryMutationRequest
	if err := decodeJSON(r, &input); err != nil {
		writeError(w, r, http.StatusBadRequest, "INVALID_REQUEST", "Invalid request body.", nil)
		return
	}
	isActive := true
	if input.IsActive != nil {
		isActive = *input.IsActive
	}

	cat, err := h.catalog.UpdateCategory(r.Context(), &catalogv1.UpdateCategoryRequest{
		UserId:      callerID(r),
		Id:          id,
		Name:        input.Name,
		Emoji:       input.Emoji,
		Description: input.Description,
		SortOrder:   input.SortOrder,
		IsActive:    isActive,
	})
	if err != nil {
		h.writeError(w, r, err, "You do not have permission to update categories.")
		return
	}
	writeEnvelope(w, http.StatusOK, toAdminCategory(cat), "Category updated.")
}

func (h *AdminCategoriesHandler) delete(w http.ResponseWriter, r *http.Request) {
	id := strings.TrimSpace(r.PathValue("id"))
	if err := h.catalog.DeleteCategory(r.Context(), callerID(r), id); err != nil {
		h.writeError(w, r, err, "You do not have permission to delete categories.")
		return
	}
	writeEnvelope(w, http.StatusOK, deleteCategoryData{ID: id}, "Category deleted.")
}

func (h *AdminCategoriesHandler) writeError(w http.ResponseWriter, r *http.Request, err error, forbiddenMsg string) {
	var inUse *catalog.CategoryInUseError
	switch {
	case errors.Is(err, catalog.ErrPermissionDenied):
		writeError(w, r, http.StatusForbidden, "FORBIDDEN", forbiddenMsg, nil)
	case errors.Is(err, catalog.ErrAuthorizationUnavailable):
		writeError(w, r, http.StatusServiceUnavailable, "AUTHORIZATION_SERVICE_UNAVAILABLE", "Authorization service is unavailable.", nil)
	case errors.Is(err, catalog.ErrCategoryNotFound):
		writeError(w, r, http.StatusNotFound, "CATEGORY_NOT_FOUND", "Category not found.", nil)
	case errors.Is(err, catalog.ErrCategoryExists):
		writeError(w, r, http.StatusConflict, "CATEGORY_ID_EXISTS", "A category with this slug already exists.", nil)
	case errors.As(err, &inUse):
		var fields map[string]string
		if inUse.ProductCount != "" {
			fields = map[string]string{"productCount": inUse.ProductCount}
		}
		writeError(w, r, http.StatusConflict, "CATEGORY_IN_USE", "Cannot delete a category while products are still assigned to it.", fields)
	case errors.Is(err, catalog.ErrCategoryInUse):
		writeError(w, r, http.StatusConflict, "CATEGORY_IN_USE", "Cannot delete a category while products are still assigned to it.", nil)
	case status.Code(err) == codes.InvalidArgument:
		writeError(w, r, http.StatusBadRequest, "INVALID_REQUEST", normalizeUpstreamCategoryInvalidArgument(status.Convert(err).Message()), nil)
	default:
		writeError(w, r, http.StatusBadGateway, "CATALOG_UNAVAILABLE", "Catalog service is unavailable.", nil)
	}
}

var upstreamCategoryFieldReplacer = strings.NewReplacer(
	"sort_order", "sortOrder",
	"is_active", "isActive",
	"user_id", "userId",
)

func normalizeUpstreamCategoryInvalidArgument(msg string) string {
	return upstreamCategoryFieldReplacer.Replace(msg)
}

func toAdminCategory(cat *catalogv1.Category) adminCategory {
	return adminCategory{
		ID:                 cat.GetId(),
		Name:               cat.GetName(),
		Emoji:              cat.GetEmoji(),
		Description:        cat.GetDescription(),
		SortOrder:          cat.GetSortOrder(),
		IsActive:           cat.GetIsActive(),
		ActiveProductCount: cat.GetActiveProductCount(),
		TotalProductCount:  cat.GetTotalProductCount(),
		CreatedAt:          cat.GetCreatedAt(),
		UpdatedAt:          cat.GetUpdatedAt(),
	}
}
