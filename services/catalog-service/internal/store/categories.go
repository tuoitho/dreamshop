package store

import (
	"context"
	"errors"
	"fmt"
	"strings"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"

	"ecommerce.local/catalog-service/internal/domain"
)

const pgForeignKeyViolation = "23503"

// ListStorefrontCategories returns active categories ordered by sort_order ASC, id ASC
// alongside active product counts.
func (s *Store) ListStorefrontCategories(ctx context.Context) ([]*domain.Category, error) {
	rows, err := s.pool.Query(ctx, `
		SELECT c.id, c.name, c.emoji, c.description, c.sort_order, c.is_active,
		       COUNT(p.id) FILTER (WHERE p.deleted_at IS NULL) AS active_product_count,
		       COUNT(p.id) AS total_product_count,
		       c.created_at, c.updated_at
		FROM categories c
		LEFT JOIN products p ON p.category_id = c.id
		WHERE c.is_active = true
		GROUP BY c.id
		ORDER BY c.sort_order ASC, c.id ASC
	`)
	if err != nil {
		return nil, fmt.Errorf("list storefront categories: %w", err)
	}
	defer rows.Close()

	return scanCategories(rows)
}

// ListAdminCategories returns categories matching the filter alongside global active/hidden counts.
func (s *Store) ListAdminCategories(ctx context.Context, filter domain.AdminCategoryFilter) (*domain.AdminCategoryListResult, error) {
	filter = filter.Normalize()

	var activeCount, hiddenCount int64
	if err := s.pool.QueryRow(ctx, `
		SELECT
			COUNT(*) FILTER (WHERE is_active = true),
			COUNT(*) FILTER (WHERE is_active = false)
		FROM categories
	`).Scan(&activeCount, &hiddenCount); err != nil {
		return nil, fmt.Errorf("count admin category statuses: %w", err)
	}

	clauses := []string{"1=1"}
	var args []any
	next := func(v any) string {
		args = append(args, v)
		return fmt.Sprintf("$%d", len(args))
	}

	switch filter.Status {
	case domain.CategoryStatusActive:
		clauses = append(clauses, "c.is_active = true")
	case domain.CategoryStatusHidden:
		clauses = append(clauses, "c.is_active = false")
	}
	if filter.Query != "" {
		pat := next("%" + filter.Query + "%")
		clauses = append(clauses, fmt.Sprintf("(c.id ILIKE %s OR c.name ILIKE %s OR c.description ILIKE %s)", pat, pat, pat))
	}

	rows, err := s.pool.Query(ctx, `
		SELECT c.id, c.name, c.emoji, c.description, c.sort_order, c.is_active,
		       COUNT(p.id) FILTER (WHERE p.deleted_at IS NULL) AS active_product_count,
		       COUNT(p.id) AS total_product_count,
		       c.created_at, c.updated_at
		FROM categories c
		LEFT JOIN products p ON p.category_id = c.id
		WHERE `+strings.Join(clauses, " AND ")+`
		GROUP BY c.id
		ORDER BY c.sort_order ASC, c.id ASC
	`, args...)
	if err != nil {
		return nil, fmt.Errorf("list admin categories: %w", err)
	}
	defer rows.Close()

	items, err := scanCategories(rows)
	if err != nil {
		return nil, err
	}

	return &domain.AdminCategoryListResult{
		Items:       items,
		ActiveCount: activeCount,
		HiddenCount: hiddenCount,
	}, nil
}

// GetCategoryByID returns a single category with its product counts.
func (s *Store) GetCategoryByID(ctx context.Context, id string) (*domain.Category, error) {
	var c domain.Category
	err := s.pool.QueryRow(ctx, `
		SELECT c.id, c.name, c.emoji, c.description, c.sort_order, c.is_active,
		       COUNT(p.id) FILTER (WHERE p.deleted_at IS NULL) AS active_product_count,
		       COUNT(p.id) AS total_product_count,
		       c.created_at, c.updated_at
		FROM categories c
		LEFT JOIN products p ON p.category_id = c.id
		WHERE c.id = $1
		GROUP BY c.id
	`, id).Scan(
		&c.ID, &c.Name, &c.Emoji, &c.Description, &c.SortOrder, &c.IsActive,
		&c.ActiveProductCount, &c.TotalProductCount, &c.CreatedAt, &c.UpdatedAt,
	)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, domain.ErrCategoryNotFound
	}
	if err != nil {
		return nil, fmt.Errorf("get category %q: %w", id, err)
	}
	return &c, nil
}

// CreateCategory inserts a new category row.
func (s *Store) CreateCategory(ctx context.Context, cat *domain.Category) (*domain.Category, error) {
	_, err := s.pool.Exec(ctx, `
		INSERT INTO categories (id, name, emoji, description, sort_order, is_active, created_at, updated_at)
		VALUES ($1, $2, $3, $4, $5, $6, now(), now())
	`, cat.ID, cat.Name, cat.Emoji, cat.Description, cat.SortOrder, cat.IsActive)
	if err != nil {
		var pgErr *pgconn.PgError
		if errors.As(err, &pgErr) && pgErr.Code == pgUniqueViolation {
			return nil, domain.ErrCategoryExists
		}
		return nil, fmt.Errorf("insert category %q: %w", cat.ID, err)
	}
	return s.GetCategoryByID(ctx, cat.ID)
}

// UpdateCategory modifies an existing category row.
func (s *Store) UpdateCategory(ctx context.Context, cat *domain.Category) (*domain.Category, error) {
	tag, err := s.pool.Exec(ctx, `
		UPDATE categories
		SET name = $2,
		    emoji = $3,
		    description = $4,
		    sort_order = $5,
		    is_active = $6,
		    updated_at = now()
		WHERE id = $1
	`, cat.ID, cat.Name, cat.Emoji, cat.Description, cat.SortOrder, cat.IsActive)
	if err != nil {
		return nil, fmt.Errorf("update category %q: %w", cat.ID, err)
	}
	if tag.RowsAffected() == 0 {
		return nil, domain.ErrCategoryNotFound
	}
	return s.GetCategoryByID(ctx, cat.ID)
}

// DeleteCategory removes a category when no products (active or soft-deleted) reference it.
func (s *Store) DeleteCategory(ctx context.Context, id string) error {
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return fmt.Errorf("begin delete category tx: %w", err)
	}
	defer func() { _ = tx.Rollback(ctx) }()

	var lockedID string
	err = tx.QueryRow(ctx, "SELECT id FROM categories WHERE id = $1 FOR UPDATE", id).Scan(&lockedID)
	if errors.Is(err, pgx.ErrNoRows) {
		return domain.ErrCategoryNotFound
	}
	if err != nil {
		return fmt.Errorf("lock category %q: %w", id, err)
	}

	var refCount int64
	if err := tx.QueryRow(ctx, "SELECT COUNT(*) FROM products WHERE category_id = $1", id).Scan(&refCount); err != nil {
		return fmt.Errorf("count products referencing category %q: %w", id, err)
	}
	if refCount > 0 {
		return &domain.CategoryInUseError{CategoryID: id, ProductCount: refCount}
	}

	if _, err := tx.Exec(ctx, "DELETE FROM categories WHERE id = $1", id); err != nil {
		var pgErr *pgconn.PgError
		if errors.As(err, &pgErr) && pgErr.Code == pgForeignKeyViolation {
			return &domain.CategoryInUseError{CategoryID: id, ProductCount: 1}
		}
		return fmt.Errorf("delete category %q: %w", id, err)
	}

	if err := tx.Commit(ctx); err != nil {
		return fmt.Errorf("commit delete category %q: %w", id, err)
	}
	return nil
}

func scanCategories(rows pgx.Rows) ([]*domain.Category, error) {
	var out []*domain.Category
	for rows.Next() {
		c := &domain.Category{}
		if err := rows.Scan(
			&c.ID, &c.Name, &c.Emoji, &c.Description, &c.SortOrder, &c.IsActive,
			&c.ActiveProductCount, &c.TotalProductCount, &c.CreatedAt, &c.UpdatedAt,
		); err != nil {
			return nil, fmt.Errorf("scan category row: %w", err)
		}
		out = append(out, c)
	}
	if err := rows.Err(); err != nil {
		return nil, fmt.Errorf("iterate category rows: %w", err)
	}
	return out, nil
}
