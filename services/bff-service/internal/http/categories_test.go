package http

import (
	"context"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"ecommerce.local/bff-service/internal/catalog"
	catalogv1 "ecommerce.local/contracts/go/catalog/v1"
	"google.golang.org/grpc/codes"
	"google.golang.org/grpc/status"
)

func TestStorefrontCategoriesEndpoint(t *testing.T) {
	client := &fakeCatalogClient{
		listStorefrontCatFn: func(_ context.Context) (*catalogv1.ListStorefrontCategoriesResponse, error) {
			return &catalogv1.ListStorefrontCategoriesResponse{
				Items: []*catalogv1.Category{
					{
						Id:                 "dien-thoai",
						Name:               "Điện thoại",
						Emoji:              "📱",
						Description:        "Smartphone chính hãng",
						SortOrder:          10,
						IsActive:           true,
						ActiveProductCount: 2,
					},
				},
			}, nil
		},
	}
	mux := http.NewServeMux()
	NewCategoriesHandler(client).Register(mux)

	req := httptest.NewRequest(http.MethodGet, "/api/v1/storefront/categories", nil)
	rec := httptest.NewRecorder()
	mux.ServeHTTP(rec, req)

	if rec.Code != http.StatusOK {
		t.Fatalf("expected 200, got %d: %s", rec.Code, rec.Body.String())
	}
	body := decodeBody(t, rec)
	data := body["data"].(map[string]any)
	items := data["items"].([]any)
	if len(items) != 1 {
		t.Fatalf("expected 1 category, got %d", len(items))
	}
	first := items[0].(map[string]any)
	if first["id"] != "dien-thoai" || first["name"] != "Điện thoại" || first["sortOrder"] != float64(10) {
		t.Fatalf("unexpected category item: %#v", first)
	}
}

func TestAdminCategoriesCRUDAndErrors(t *testing.T) {
	client := &fakeCatalogClient{
		listAdminCatFn: func(_ context.Context, req *catalogv1.ListAdminCategoriesRequest) (*catalogv1.ListAdminCategoriesResponse, error) {
			if req.GetUserId() != "admin-1" || req.GetQuery() != "dien" || req.GetStatus() != "active" {
				t.Fatalf("unexpected list req: %+v", req)
			}
			return &catalogv1.ListAdminCategoriesResponse{
				Items: []*catalogv1.Category{
					{
						Id:                 "dien-thoai",
						Name:               "Điện thoại",
						Emoji:              "📱",
						Description:        "Smartphone chính hãng",
						SortOrder:          10,
						IsActive:           true,
						ActiveProductCount: 2,
						TotalProductCount:  2,
						CreatedAt:          "2026-11-27T00:00:00Z",
						UpdatedAt:          "2026-11-27T00:00:00Z",
					},
				},
				ActiveCount: 1,
				HiddenCount: 0,
			}, nil
		},
		createCategoryFn: func(_ context.Context, req *catalogv1.CreateCategoryRequest) (*catalogv1.Category, error) {
			if !req.GetIsActive() {
				t.Fatalf("expected default isActive=true when omitted")
			}
			if req.GetId() == "dup" {
				return nil, catalog.ErrCategoryExists
			}
			return &catalogv1.Category{
				Id:        "phu-kien",
				Name:      req.GetName(),
				Emoji:     req.GetEmoji(),
				SortOrder: req.GetSortOrder(),
				IsActive:  req.GetIsActive(),
			}, nil
		},
		updateCategoryFn: func(_ context.Context, req *catalogv1.UpdateCategoryRequest) (*catalogv1.Category, error) {
			if req.GetId() == "missing" {
				return nil, catalog.ErrCategoryNotFound
			}
			return &catalogv1.Category{
				Id:        req.GetId(),
				Name:      req.GetName(),
				Emoji:     req.GetEmoji(),
				SortOrder: req.GetSortOrder(),
				IsActive:  req.GetIsActive(),
			}, nil
		},
		deleteCategoryFn: func(_ context.Context, _, id string) error {
			switch id {
			case "dien-thoai":
				return &catalog.CategoryInUseError{CategoryID: id, ProductCount: "2"}
			case "forbidden":
				return catalog.ErrPermissionDenied
			case "bad":
				return status.Error(codes.InvalidArgument, "sort_order: must be non-negative")
			default:
				return nil
			}
		},
	}

	mux := http.NewServeMux()
	NewAdminCategoriesHandler(client).Register(mux)

	// Unauthenticated -> 401
	unauthReq := httptest.NewRequest(http.MethodGet, "/api/v1/admin/categories", nil)
	unauthRec := httptest.NewRecorder()
	mux.ServeHTTP(unauthRec, unauthReq)
	if unauthRec.Code != http.StatusUnauthorized {
		t.Fatalf("expected 401, got %d", unauthRec.Code)
	}

	// List
	listReq := httptest.NewRequest(http.MethodGet, "/api/v1/admin/categories?q=dien&status=active", nil)
	listReq.Header.Set("X-User-Id", "admin-1")
	listRec := httptest.NewRecorder()
	mux.ServeHTTP(listRec, listReq)
	if listRec.Code != http.StatusOK {
		t.Fatalf("list expected 200, got %d: %s", listRec.Code, listRec.Body.String())
	}

	// Create (default isActive=true)
	createReq := httptest.NewRequest(http.MethodPost, "/api/v1/admin/categories", strings.NewReader(`{"name":"Phụ kiện","emoji":"🔌","sortOrder":90}`))
	createReq.Header.Set("Content-Type", "application/json")
	createReq.Header.Set("X-User-Id", "admin-1")
	createRec := httptest.NewRecorder()
	mux.ServeHTTP(createRec, createReq)
	if createRec.Code != http.StatusCreated {
		t.Fatalf("create expected 201, got %d: %s", createRec.Code, createRec.Body.String())
	}

	// Duplicate -> 409 CATEGORY_ID_EXISTS
	dupReq := httptest.NewRequest(http.MethodPost, "/api/v1/admin/categories", strings.NewReader(`{"id":"dup","name":"Dup"}`))
	dupReq.Header.Set("Content-Type", "application/json")
	dupReq.Header.Set("X-User-Id", "admin-1")
	dupRec := httptest.NewRecorder()
	mux.ServeHTTP(dupRec, dupReq)
	if dupRec.Code != http.StatusConflict || decodeBody(t, dupRec)["code"] != "CATEGORY_ID_EXISTS" {
		t.Fatalf("dup expected 409 CATEGORY_ID_EXISTS, got %d: %s", dupRec.Code, dupRec.Body.String())
	}

	// Update not found -> 404 CATEGORY_NOT_FOUND
	updMissingReq := httptest.NewRequest(http.MethodPut, "/api/v1/admin/categories/missing", strings.NewReader(`{"name":"X","isActive":false}`))
	updMissingReq.Header.Set("Content-Type", "application/json")
	updMissingReq.Header.Set("X-User-Id", "admin-1")
	updMissingRec := httptest.NewRecorder()
	mux.ServeHTTP(updMissingRec, updMissingReq)
	if updMissingRec.Code != http.StatusNotFound || decodeBody(t, updMissingRec)["code"] != "CATEGORY_NOT_FOUND" {
		t.Fatalf("update missing expected 404, got %d: %s", updMissingRec.Code, updMissingRec.Body.String())
	}

	// Delete in use -> 409 CATEGORY_IN_USE with errors.productCount
	delInUseReq := httptest.NewRequest(http.MethodDelete, "/api/v1/admin/categories/dien-thoai", nil)
	delInUseReq.Header.Set("X-User-Id", "admin-1")
	delInUseRec := httptest.NewRecorder()
	mux.ServeHTTP(delInUseRec, delInUseReq)
	if delInUseRec.Code != http.StatusConflict {
		t.Fatalf("delete in use expected 409, got %d: %s", delInUseRec.Code, delInUseRec.Body.String())
	}
	inUseBody := decodeBody(t, delInUseRec)
	if inUseBody["code"] != "CATEGORY_IN_USE" {
		t.Fatalf("expected CATEGORY_IN_USE, got %v", inUseBody["code"])
	}
	errsMap := inUseBody["errors"].(map[string]any)
	if errsMap["productCount"] != "2" {
		t.Fatalf("expected productCount=2, got %#v", errsMap)
	}

	// Delete forbidden -> 403
	delForbReq := httptest.NewRequest(http.MethodDelete, "/api/v1/admin/categories/forbidden", nil)
	delForbReq.Header.Set("X-User-Id", "admin-1")
	delForbRec := httptest.NewRecorder()
	mux.ServeHTTP(delForbRec, delForbReq)
	if delForbRec.Code != http.StatusForbidden {
		t.Fatalf("delete forbidden expected 403, got %d", delForbRec.Code)
	}

	// Delete success -> 200
	delOkReq := httptest.NewRequest(http.MethodDelete, "/api/v1/admin/categories/phu-kien", nil)
	delOkReq.Header.Set("X-User-Id", "admin-1")
	delOkRec := httptest.NewRecorder()
	mux.ServeHTTP(delOkRec, delOkReq)
	if delOkRec.Code != http.StatusOK {
		t.Fatalf("delete ok expected 200, got %d: %s", delOkRec.Code, delOkRec.Body.String())
	}
}

func TestAdminProductMutationMapsCategoryNotFoundTo400(t *testing.T) {
	client := &fakeCatalogClient{
		createProductFn: func(_ context.Context, _ *catalogv1.CreateProductRequest) (*catalogv1.GetProductResponse, error) {
			return nil, catalog.ErrCategoryNotFound
		},
	}
	mux := http.NewServeMux()
	NewAdminProductsHandler(client).Register(mux)

	payload := `{"name":"Test Phone","brand":"Nova","categoryId":"missing-cat","variants":[{"label":"Standard","price":1000000}]}`
	req := httptest.NewRequest(http.MethodPost, "/api/v1/admin/products", strings.NewReader(payload))
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("X-User-Id", "admin-1")
	rec := httptest.NewRecorder()
	mux.ServeHTTP(rec, req)

	if rec.Code != http.StatusBadRequest {
		t.Fatalf("expected 400, got %d: %s", rec.Code, rec.Body.String())
	}
	body := decodeBody(t, rec)
	if body["code"] != "CATEGORY_NOT_FOUND" {
		t.Fatalf("expected code CATEGORY_NOT_FOUND, got %v", body["code"])
	}
	errsMap, ok := body["errors"].(map[string]any)
	if !ok {
		t.Fatalf("expected errors object, got %#v", body["errors"])
	}
	if msg, ok := errsMap["categoryId"].(string); !ok || msg == "" {
		t.Fatalf("expected non-empty string errors.categoryId, got %#v", errsMap)
	}
}
