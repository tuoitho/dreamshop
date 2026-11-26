package grpc

import (
	"context"
	"sort"
	"strings"
	"testing"
	"time"

	"ecommerce.local/catalog-service/internal/domain"
	catalogv1 "ecommerce.local/contracts/go/catalog/v1"
	commonv1 "ecommerce.local/contracts/go/common/v1"
	"google.golang.org/genproto/googleapis/rpc/errdetails"
	"google.golang.org/grpc/codes"
	"google.golang.org/grpc/status"
)

type categoryMemoryRepo struct {
	*memoryRepo
	categories map[string]*domain.Category
}

func newCategoryMemoryRepo() *categoryMemoryRepo {
	now := time.Now().UTC()
	return &categoryMemoryRepo{
		memoryRepo: &memoryRepo{products: demoProducts()},
		categories: map[string]*domain.Category{
			"dien-thoai": {
				ID: "dien-thoai", Name: "Điện thoại", Emoji: "📱",
				Description: "Smartphone chính hãng", SortOrder: 10, IsActive: true,
				CreatedAt: now, UpdatedAt: now,
			},
			"tai-nghe": {
				ID: "tai-nghe", Name: "Tai nghe", Emoji: "🎧",
				Description: "Tai nghe không dây", SortOrder: 30, IsActive: false,
				CreatedAt: now, UpdatedAt: now,
			},
		},
	}
}

func (r *categoryMemoryRepo) countsFor(catID string) (active int64, total int64) {
	for _, p := range r.products {
		if p.CategoryID == catID {
			total++
			if !p.Deleted {
				active++
			}
		}
	}
	return active, total
}

func (r *categoryMemoryRepo) Create(ctx context.Context, product *domain.Product, orphanGrace time.Duration) (*domain.Product, error) {
	cat, ok := r.categories[product.CategoryID]
	if !ok {
		return nil, domain.ErrCategoryNotFound
	}
	product.CategoryName = cat.Name
	return r.memoryRepo.Create(ctx, product, orphanGrace)
}

func (r *categoryMemoryRepo) ListStorefrontCategories(_ context.Context) ([]*domain.Category, error) {
	var out []*domain.Category
	for _, c := range r.categories {
		if !c.IsActive {
			continue
		}
		cp := *c
		cp.ActiveProductCount, cp.TotalProductCount = r.countsFor(c.ID)
		out = append(out, &cp)
	}
	sort.Slice(out, func(i, j int) bool {
		if out[i].SortOrder != out[j].SortOrder {
			return out[i].SortOrder < out[j].SortOrder
		}
		return out[i].ID < out[j].ID
	})
	return out, nil
}

func (r *categoryMemoryRepo) ListAdminCategories(_ context.Context, filter domain.AdminCategoryFilter) (*domain.AdminCategoryListResult, error) {
	filter = filter.Normalize()
	var activeCount, hiddenCount int64
	var out []*domain.Category
	q := strings.ToLower(filter.Query)
	for _, c := range r.categories {
		if c.IsActive {
			activeCount++
		} else {
			hiddenCount++
		}
		if filter.Status == domain.CategoryStatusActive && !c.IsActive {
			continue
		}
		if filter.Status == domain.CategoryStatusHidden && c.IsActive {
			continue
		}
		if q != "" &&
			!strings.Contains(strings.ToLower(c.ID), q) &&
			!strings.Contains(strings.ToLower(c.Name), q) &&
			!strings.Contains(strings.ToLower(c.Description), q) {
			continue
		}
		cp := *c
		cp.ActiveProductCount, cp.TotalProductCount = r.countsFor(c.ID)
		out = append(out, &cp)
	}
	sort.Slice(out, func(i, j int) bool {
		if out[i].SortOrder != out[j].SortOrder {
			return out[i].SortOrder < out[j].SortOrder
		}
		return out[i].ID < out[j].ID
	})
	return &domain.AdminCategoryListResult{
		Items:       out,
		ActiveCount: activeCount,
		HiddenCount: hiddenCount,
	}, nil
}

func (r *categoryMemoryRepo) GetCategoryByID(_ context.Context, id string) (*domain.Category, error) {
	c, ok := r.categories[id]
	if !ok {
		return nil, domain.ErrCategoryNotFound
	}
	cp := *c
	cp.ActiveProductCount, cp.TotalProductCount = r.countsFor(c.ID)
	return &cp, nil
}

func (r *categoryMemoryRepo) CreateCategory(_ context.Context, cat *domain.Category) (*domain.Category, error) {
	if _, exists := r.categories[cat.ID]; exists {
		return nil, domain.ErrCategoryExists
	}
	now := time.Now().UTC()
	cp := *cat
	cp.CreatedAt = now
	cp.UpdatedAt = now
	r.categories[cp.ID] = &cp
	return &cp, nil
}

func (r *categoryMemoryRepo) UpdateCategory(_ context.Context, cat *domain.Category) (*domain.Category, error) {
	existing, ok := r.categories[cat.ID]
	if !ok {
		return nil, domain.ErrCategoryNotFound
	}
	cp := *cat
	cp.CreatedAt = existing.CreatedAt
	cp.UpdatedAt = time.Now().UTC()
	r.categories[cp.ID] = &cp
	for _, p := range r.products {
		if p.CategoryID == cp.ID {
			p.CategoryName = cp.Name
		}
	}
	cp.ActiveProductCount, cp.TotalProductCount = r.countsFor(cp.ID)
	return &cp, nil
}

func (r *categoryMemoryRepo) DeleteCategory(_ context.Context, id string) error {
	if _, ok := r.categories[id]; !ok {
		return domain.ErrCategoryNotFound
	}
	_, total := r.countsFor(id)
	if total > 0 {
		return &domain.CategoryInUseError{CategoryID: id, ProductCount: total}
	}
	delete(r.categories, id)
	return nil
}

func TestCategoryStorefrontAndAdminCRUDAndAuthorization(t *testing.T) {
	repo := newCategoryMemoryRepo()
	auth := &mapAuthorization{
		perms: map[string]bool{
			"category.view":   true,
			"category.create": true,
			"category.update": true,
			"category.delete": true,
			"product.create":  true,
		},
	}
	client := newAdminTestClient(t, repo, auth)
	ctx := context.Background()

	// Storefront returns only active categories.
	sfResp, err := client.ListStorefrontCategories(ctx, &catalogv1.ListStorefrontCategoriesRequest{})
	if err != nil {
		t.Fatalf("ListStorefrontCategories: %v", err)
	}
	if len(sfResp.GetItems()) != 1 || sfResp.GetItems()[0].GetId() != "dien-thoai" || sfResp.GetItems()[0].GetActiveProductCount() != 2 {
		t.Fatalf("unexpected storefront categories: %+v", sfResp.GetItems())
	}

	// Admin returns all categories + counts.
	admResp, err := client.ListAdminCategories(ctx, &catalogv1.ListAdminCategoriesRequest{UserId: "admin-1"})
	if err != nil {
		t.Fatalf("ListAdminCategories: %v", err)
	}
	if len(admResp.GetItems()) != 2 || admResp.GetActiveCount() != 1 || admResp.GetHiddenCount() != 1 {
		t.Fatalf("unexpected admin categories: %+v", admResp)
	}

	// Create category with auto-generated slug.
	createResp, err := client.CreateCategory(ctx, &catalogv1.CreateCategoryRequest{
		UserId:      "admin-1",
		Name:        "Phụ kiện Gaming",
		Emoji:       "🎮",
		Description: "Chuột, bàn phím cơ",
		SortOrder:   5,
		IsActive:    true,
	})
	if err != nil {
		t.Fatalf("CreateCategory: %v", err)
	}
	if createResp.GetCategory().GetId() != "phu-kien-gaming" {
		t.Fatalf("created category id = %q, want phu-kien-gaming", createResp.GetCategory().GetId())
	}

	// Duplicate ID fails with CATEGORY_ID_EXISTS.
	_, err = client.CreateCategory(ctx, &catalogv1.CreateCategoryRequest{
		UserId: "admin-1",
		Id:     "phu-kien-gaming",
		Name:   "Duplicate",
	})
	assertErrorReason(t, err, codes.AlreadyExists, "CATEGORY_ID_EXISTS")

	// Update category renames it and changes visibility.
	updResp, err := client.UpdateCategory(ctx, &catalogv1.UpdateCategoryRequest{
		UserId:      "admin-1",
		Id:          "dien-thoai",
		Name:        "Smartphone",
		Emoji:       "📲",
		Description: "Điện thoại thông minh",
		SortOrder:   10,
		IsActive:    true,
	})
	if err != nil {
		t.Fatalf("UpdateCategory: %v", err)
	}
	if updResp.GetCategory().GetName() != "Smartphone" {
		t.Fatalf("updated name = %q, want Smartphone", updResp.GetCategory().GetName())
	}

	// Delete category still referenced by products fails with CATEGORY_IN_USE + product_count metadata.
	_, err = client.DeleteCategory(ctx, &catalogv1.DeleteCategoryRequest{
		UserId: "admin-1",
		Id:     "dien-thoai",
	})
	assertErrorReason(t, err, codes.FailedPrecondition, "CATEGORY_IN_USE")
	st := status.Convert(err)
	var foundCount string
	for _, d := range st.Details() {
		if info, ok := d.(*errdetails.ErrorInfo); ok {
			foundCount = info.GetMetadata()["product_count"]
		}
	}
	if foundCount != "2" {
		t.Fatalf("expected product_count=2 metadata, got %q", foundCount)
	}

	// Delete unused category succeeds.
	delResp, err := client.DeleteCategory(ctx, &catalogv1.DeleteCategoryRequest{
		UserId: "admin-1",
		Id:     "phu-kien-gaming",
	})
	if err != nil || delResp.GetId() != "phu-kien-gaming" {
		t.Fatalf("DeleteCategory(unused): %v, %+v", err, delResp)
	}

	// Creating product with unknown category returns CATEGORY_NOT_FOUND.
	_, err = client.CreateProduct(ctx, &catalogv1.CreateProductRequest{
		UserId:     "admin-1",
		Name:       "Unknown Cat Product",
		Brand:      "Brand",
		CategoryId: "khong-ton-tai",
		Variants: []*catalogv1.ProductVariant{
			{Label: "Default", Price: &commonv1.Money{Currency: "VND", AmountMinor: 100000}},
		},
	})
	assertErrorReason(t, err, codes.NotFound, "CATEGORY_NOT_FOUND")

	// Operator with only product.view can list admin categories for dropdowns,
	// but cannot create/update/delete categories.
	prodViewerClient := newAdminTestClient(t, repo, &mapAuthorization{perms: map[string]bool{"product.view": true}})
	if _, err := prodViewerClient.ListAdminCategories(ctx, &catalogv1.ListAdminCategoriesRequest{UserId: "viewer-1"}); err != nil {
		t.Fatalf("ListAdminCategories with product.view should succeed: %v", err)
	}
	_, err = prodViewerClient.CreateCategory(ctx, &catalogv1.CreateCategoryRequest{UserId: "viewer-1", Name: "Test"})
	assertErrorReason(t, err, codes.PermissionDenied, "CATEGORY_PERMISSION_DENIED")

	// Operator with no catalog permissions is denied ListAdminCategories.
	noPermClient := newAdminTestClient(t, repo, &mapAuthorization{perms: map[string]bool{}})
	_, err = noPermClient.ListAdminCategories(ctx, &catalogv1.ListAdminCategoriesRequest{UserId: "guest-1"})
	assertErrorReason(t, err, codes.PermissionDenied, "CATEGORY_PERMISSION_DENIED")
}
