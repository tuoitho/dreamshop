package domain

import (
	"errors"
	"testing"
)

func TestValidateAndPrepareCategoryCreateGeneratesVietnameseSlugAndDefaults(t *testing.T) {
	cat, err := ValidateAndPrepareCategoryCreate(&Category{
		Name:        "  Phụ Kiện Điện Thoại!  ",
		Description: "  Cáp sạc, ốp lưng chính hãng  ",
		SortOrder:   90,
		IsActive:    true,
	})
	if err != nil {
		t.Fatalf("ValidateAndPrepareCategoryCreate() error = %v", err)
	}
	if cat.ID != "phu-kien-dien-thoai" {
		t.Fatalf("ID = %q, want phu-kien-dien-thoai", cat.ID)
	}
	if cat.Name != "Phụ Kiện Điện Thoại!" {
		t.Fatalf("Name = %q", cat.Name)
	}
	if cat.Emoji != defaultCategoryEmoji {
		t.Fatalf("Emoji = %q, want default %q", cat.Emoji, defaultCategoryEmoji)
	}
	if cat.Description != "Cáp sạc, ốp lưng chính hãng" {
		t.Fatalf("Description = %q", cat.Description)
	}
}

func TestValidateAndPrepareCategoryRejectsInvalidInputs(t *testing.T) {
	cases := []struct {
		name string
		fn   func() (*Category, error)
	}{
		{
			name: "nil create",
			fn:   func() (*Category, error) { return ValidateAndPrepareCategoryCreate(nil) },
		},
		{
			name: "blank name",
			fn:   func() (*Category, error) { return ValidateAndPrepareCategoryCreate(&Category{Name: "   "}) },
		},
		{
			name: "invalid custom id",
			fn:   func() (*Category, error) { return ValidateAndPrepareCategoryCreate(&Category{ID: "bad_id!", Name: "Ok"}) },
		},
		{
			name: "negative sort order",
			fn:   func() (*Category, error) { return ValidateAndPrepareCategoryCreate(&Category{Name: "Ok", SortOrder: -1}) },
		},
		{
			name: "update missing id",
			fn:   func() (*Category, error) { return ValidateAndPrepareCategoryUpdate(&Category{Name: "Ok"}) },
		},
	}

	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			_, err := tc.fn()
			var valErr *ValidationError
			if !errors.As(err, &valErr) {
				t.Fatalf("expected *ValidationError, got %v", err)
			}
		})
	}
}

func TestCategoryInUseErrorUnwrapsToSentinel(t *testing.T) {
	err := &CategoryInUseError{CategoryID: "laptop", ProductCount: 3}
	if !errors.Is(err, ErrCategoryInUse) {
		t.Fatalf("expected CategoryInUseError to match ErrCategoryInUse")
	}
}

func TestAdminCategoryFilterNormalize(t *testing.T) {
	if got := (AdminCategoryFilter{Query: "  abc ", Status: "HIDDEN"}).Normalize(); got.Query != "abc" || got.Status != CategoryStatusHidden {
		t.Fatalf("Normalize() = %+v", got)
	}
	if got := (AdminCategoryFilter{Status: "unknown"}).Normalize(); got.Status != CategoryStatusAll {
		t.Fatalf("Normalize(unknown) = %+v", got)
	}
}
