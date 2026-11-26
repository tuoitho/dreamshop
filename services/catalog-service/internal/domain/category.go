package domain

import (
	"context"
	"errors"
	"fmt"
	"strings"
	"time"
	"unicode/utf8"
)

const (
	CategoryStatusAll    = "all"
	CategoryStatusActive = "active"
	CategoryStatusHidden = "hidden"

	defaultCategoryEmoji = "📦"
)

var (
	// ErrCategoryNotFound is returned when no category matches the requested id.
	ErrCategoryNotFound = errors.New("category not found")

	// ErrCategoryExists is returned when creating a category whose slug id already exists.
	ErrCategoryExists = errors.New("category already exists")

	// ErrCategoryInUse is returned when attempting to delete a category referenced by products.
	ErrCategoryInUse = errors.New("category is referenced by products")
)

// CategoryInUseError wraps ErrCategoryInUse with the exact referencing product count.
type CategoryInUseError struct {
	CategoryID   string
	ProductCount int64
}

func (e *CategoryInUseError) Error() string {
	return fmt.Sprintf("category %q is referenced by %d product(s)", e.CategoryID, e.ProductCount)
}

func (e *CategoryInUseError) Unwrap() error {
	return ErrCategoryInUse
}

// Category is a catalog-owned product category.
type Category struct {
	ID                 string
	Name               string
	Emoji              string
	Description        string
	SortOrder          int32
	IsActive           bool
	ActiveProductCount int64
	TotalProductCount  int64
	CreatedAt          time.Time
	UpdatedAt          time.Time
}

// AdminCategoryFilter filters ListAdminCategories.
type AdminCategoryFilter struct {
	Query  string
	Status string
}

// Normalize clamps filter values to canonical tokens.
func (f AdminCategoryFilter) Normalize() AdminCategoryFilter {
	f.Query = strings.TrimSpace(f.Query)
	switch strings.ToLower(strings.TrimSpace(f.Status)) {
	case CategoryStatusActive:
		f.Status = CategoryStatusActive
	case CategoryStatusHidden:
		f.Status = CategoryStatusHidden
	default:
		f.Status = CategoryStatusAll
	}
	return f
}

// AdminCategoryListResult carries admin categories alongside global active/hidden totals.
type AdminCategoryListResult struct {
	Items       []*Category
	ActiveCount int64
	HiddenCount int64
}

// CategoryRepository is the persistence boundary for categories.
type CategoryRepository interface {
	ListStorefrontCategories(ctx context.Context) ([]*Category, error)
	ListAdminCategories(ctx context.Context, filter AdminCategoryFilter) (*AdminCategoryListResult, error)
	GetCategoryByID(ctx context.Context, id string) (*Category, error)
	CreateCategory(ctx context.Context, category *Category) (*Category, error)
	UpdateCategory(ctx context.Context, category *Category) (*Category, error)
	DeleteCategory(ctx context.Context, id string) error
}

// ValidateAndPrepareCategoryCreate validates and normalizes a Category for creation,
// generating a deterministic Vietnamese URL-safe slug when ID is blank.
func ValidateAndPrepareCategoryCreate(in *Category) (*Category, error) {
	if in == nil {
		return nil, &ValidationError{Message: "category is required"}
	}
	cp := *in
	cp.Name = strings.TrimSpace(cp.Name)
	if err := validateLength("name", cp.Name, 1, 100); err != nil {
		return nil, err
	}

	cp.ID = strings.TrimSpace(strings.ToLower(cp.ID))
	if cp.ID == "" {
		slug := slugifyVietnamese(cp.Name)
		if len(slug) > 64 {
			slug = strings.TrimRight(slug[:64], "-")
		}
		if len(slug) < 2 {
			slug = "danh-muc"
		}
		cp.ID = slug
	}
	if !productIDRegex.MatchString(cp.ID) {
		return nil, &ValidationError{Field: "id", Message: "must match ^[a-z0-9][a-z0-9-]{1,63}$"}
	}
	return validateCommonCategoryFields(&cp)
}

// ValidateAndPrepareCategoryUpdate validates and normalizes a Category update.
func ValidateAndPrepareCategoryUpdate(in *Category) (*Category, error) {
	if in == nil {
		return nil, &ValidationError{Message: "category is required"}
	}
	cp := *in
	cp.ID = strings.TrimSpace(cp.ID)
	if cp.ID == "" {
		return nil, &ValidationError{Field: "id", Message: "is required"}
	}
	if !productIDRegex.MatchString(cp.ID) {
		return nil, &ValidationError{Field: "id", Message: "must match ^[a-z0-9][a-z0-9-]{1,63}$"}
	}
	cp.Name = strings.TrimSpace(cp.Name)
	if err := validateLength("name", cp.Name, 1, 100); err != nil {
		return nil, err
	}
	return validateCommonCategoryFields(&cp)
}

func validateCommonCategoryFields(c *Category) (*Category, error) {
	c.Emoji = strings.TrimSpace(c.Emoji)
	if c.Emoji == "" {
		c.Emoji = defaultCategoryEmoji
	}
	if utf8.RuneCountInString(c.Emoji) > 16 {
		return nil, &ValidationError{Field: "emoji", Message: "must not exceed 16 characters"}
	}

	c.Description = strings.TrimSpace(c.Description)
	if utf8.RuneCountInString(c.Description) > 300 {
		return nil, &ValidationError{Field: "description", Message: "must not exceed 300 characters"}
	}

	if c.SortOrder < 0 || c.SortOrder > 999999 {
		return nil, &ValidationError{Field: "sort_order", Message: "must be between 0 and 999999"}
	}
	return c, nil
}
