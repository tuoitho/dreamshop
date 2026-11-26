package store

import (
	"context"
	"errors"
	"testing"

	"ecommerce.local/catalog-service/internal/domain"
)

func TestCategoryLifecycleAndProductSync(t *testing.T) {
	pool := isolatedStorePool(t, "catalog_categories_lifecycle_test")
	ctx := context.Background()

	if err := Migrate(ctx, pool); err != nil {
		t.Fatalf("Migrate: %v", err)
	}
	if err := Seed(ctx, pool); err != nil {
		t.Fatalf("Seed: %v", err)
	}
	repo := New(pool)

	// 1. Canonical 8 categories are seeded in sort_order.
	sfCats, err := repo.ListStorefrontCategories(ctx)
	if err != nil {
		t.Fatalf("ListStorefrontCategories: %v", err)
	}
	if len(sfCats) != 8 || sfCats[0].ID != "dien-thoai" || sfCats[0].ActiveProductCount != 2 {
		t.Fatalf("unexpected seeded storefront categories: len=%d first=%+v", len(sfCats), sfCats[0])
	}

	// 2. Create a custom category.
	created, err := repo.CreateCategory(ctx, &domain.Category{
		ID:          "phu-kien",
		Name:        "Phụ kiện",
		Emoji:       "🔌",
		Description: "Cáp sạc, pin dự phòng",
		SortOrder:   5,
		IsActive:    true,
	})
	if err != nil {
		t.Fatalf("CreateCategory: %v", err)
	}
	if created.ID != "phu-kien" || created.ActiveProductCount != 0 {
		t.Fatalf("unexpected created category: %+v", created)
	}

	// Duplicate ID -> ErrCategoryExists.
	if _, err := repo.CreateCategory(ctx, &domain.Category{ID: "phu-kien", Name: "Dup", Emoji: "📦", IsActive: true}); !errors.Is(err, domain.ErrCategoryExists) {
		t.Fatalf("expected ErrCategoryExists, got %v", err)
	}

	// 3. Rename dien-thoai and verify immediate propagation across GetByID, Search, ListAdmin, ListInventoryItems.
	if _, err := repo.UpdateCategory(ctx, &domain.Category{
		ID:          "dien-thoai",
		Name:        "Smartphone Chính Hãng",
		Emoji:       "📱",
		Description: "Điện thoại flagship",
		SortOrder:   10,
		IsActive:    true,
	}); err != nil {
		t.Fatalf("UpdateCategory(rename): %v", err)
	}

	p, err := repo.GetByID(ctx, "dt-1")
	if err != nil || p.CategoryName != "Smartphone Chính Hãng" {
		t.Fatalf("GetByID after rename: err=%v categoryName=%q", err, p.CategoryName)
	}
	searchRes, err := repo.Search(ctx, domain.SearchFilter{Query: "Smartphone Chính Hãng"})
	if err != nil || searchRes.TotalItems != 2 {
		t.Fatalf("Search by renamed category: err=%v total=%d", err, searchRes.TotalItems)
	}
	invItems, err := repo.ListInventoryItems(ctx, domain.InventoryCatalogFilter{CategoryID: "dien-thoai"})
	if err != nil || len(invItems) != 2 || invItems[0].CategoryName != "Smartphone Chính Hãng" {
		t.Fatalf("ListInventoryItems after rename: err=%v len=%d first=%+v", err, len(invItems), invItems)
	}

	// Unknown category_id on Create/Update violates FK and maps to ErrCategoryNotFound.
	if _, err := repo.Create(ctx, &domain.Product{
		ID:         "bad-cat-prod",
		Name:       "Bad Category Product",
		Brand:      "Brand",
		CategoryID: "khong-ton-tai",
		PriceMinor: 100000,
		Variants:   []domain.ProductVariant{{SkuID: "bad-cat-prod-v1", Label: "Default", PriceMinor: 100000}},
	}, 0); !errors.Is(err, domain.ErrCategoryNotFound) {
		t.Fatalf("Create with unknown category_id expected ErrCategoryNotFound, got %v", err)
	}
	if _, err := repo.Update(ctx, &domain.Product{
		ID:         "dt-1",
		Name:       p.Name,
		Brand:      p.Brand,
		CategoryID: "khong-ton-tai",
		PriceMinor: p.PriceMinor,
		Variants:   p.Variants,
	}, 0); !errors.Is(err, domain.ErrCategoryNotFound) {
		t.Fatalf("Update with unknown category_id expected ErrCategoryNotFound, got %v", err)
	}

	// 4. Hide dien-thoai -> excluded from ListStorefrontCategories AND storefront Search,
	// while GetByID and ListAdmin still see its products.
	if _, err := repo.UpdateCategory(ctx, &domain.Category{
		ID:          "dien-thoai",
		Name:        "Smartphone Chính Hãng",
		Emoji:       "📱",
		Description: "Điện thoại flagship",
		SortOrder:   10,
		IsActive:    false,
	}); err != nil {
		t.Fatalf("UpdateCategory(hide): %v", err)
	}

	sfAfterHide, err := repo.ListStorefrontCategories(ctx)
	if err != nil {
		t.Fatalf("ListStorefrontCategories after hide: %v", err)
	}
	for _, c := range sfAfterHide {
		if c.ID == "dien-thoai" {
			t.Fatalf("hidden category dien-thoai leaked into ListStorefrontCategories")
		}
	}
	hiddenSearch, err := repo.Search(ctx, domain.SearchFilter{CategoryID: "dien-thoai"})
	if err != nil || hiddenSearch.TotalItems != 0 {
		t.Fatalf("Search for hidden category should return 0 items, got err=%v total=%d", err, hiddenSearch.TotalItems)
	}
	adminRes, err := repo.ListAdmin(ctx, domain.AdminSearchFilter{CategoryID: "dien-thoai"})
	if err != nil || adminRes.TotalItems != 2 {
		t.Fatalf("ListAdmin should still return products in hidden category, got err=%v total=%d", err, adminRes.TotalItems)
	}
	if adminRes.Items[0].CategoryName != "Smartphone Chính Hãng" {
		t.Fatalf("ListAdmin item CategoryName = %q, want Smartphone Chính Hãng", adminRes.Items[0].CategoryName)
	}

	// 5. Delete category in use -> ErrCategoryInUse with count=2.
	err = repo.DeleteCategory(ctx, "dien-thoai")
	var inUse *domain.CategoryInUseError
	if !errors.As(err, &inUse) || inUse.ProductCount != 2 {
		t.Fatalf("expected CategoryInUseError(count=2), got %v", err)
	}

	// 6. Delete unused category succeeds.
	if err := repo.DeleteCategory(ctx, "phu-kien"); err != nil {
		t.Fatalf("DeleteCategory(phu-kien): %v", err)
	}
	if _, err := repo.GetCategoryByID(ctx, "phu-kien"); !errors.Is(err, domain.ErrCategoryNotFound) {
		t.Fatalf("expected ErrCategoryNotFound after delete, got %v", err)
	}
}
