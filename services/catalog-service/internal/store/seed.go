package store

import (
	"context"
	"fmt"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"ecommerce.local/catalog-service/internal/domain"
)

const seedLockKey int64 = 724918264

// Seed populates the products catalog from the embedded demo data when the
// products table is empty. It is idempotent and serialized across concurrent
// service instances: an existing catalog is left untouched so operators can
// replace the demo data without surprises.
func Seed(ctx context.Context, pool *pgxpool.Pool) error {
	tx, err := pool.Begin(ctx)
	if err != nil {
		return fmt.Errorf("begin seed transaction: %w", err)
	}
	defer func() { _ = tx.Rollback(ctx) }()

	if _, err := tx.Exec(ctx, "SELECT pg_advisory_xact_lock($1)", seedLockKey); err != nil {
		return fmt.Errorf("acquire seed lock: %w", err)
	}

	var hasProducts bool
	if err := tx.QueryRow(ctx, "SELECT EXISTS (SELECT 1 FROM products)").Scan(&hasProducts); err != nil {
		return fmt.Errorf("check products table: %w", err)
	}
	if hasProducts {
		return nil
	}

	for _, p := range seedProducts() {
		if err := insertProduct(ctx, tx, p); err != nil {
			return fmt.Errorf("seed product %q: %w", p.ID, err)
		}
	}

	if err := tx.Commit(ctx); err != nil {
		return fmt.Errorf("commit seed transaction: %w", err)
	}
	return nil
}

// insertProduct inserts a product and its child rows with stable positions.
func insertProduct(ctx context.Context, tx pgx.Tx, p *domain.Product) error {
	maxPrice := maxPriceMinor(p.PriceMinor, p.MaxPriceMinor)
	tag, err := tx.Exec(ctx, `
		INSERT INTO products (
			id, name, short_description, description, brand, category_id,
			price_amount_minor, original_price_amount_minor, max_price_amount_minor,
			rating, review_count, sold_count, is_new, badge, featured, emoji
		) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16)
		ON CONFLICT (id) DO NOTHING`,
		p.ID, p.Name, p.ShortDescription, p.Description, p.Brand, p.CategoryID,
		p.PriceMinor, p.OriginalPriceMinor, maxPrice, p.Rating, p.ReviewCount,
		p.SoldCount, p.IsNew, p.Badge, p.Featured, p.Emoji,
	)
	if err != nil {
		return fmt.Errorf("insert product row: %w", err)
	}
	if tag.RowsAffected() == 0 {
		return nil
	}

	for i, url := range p.Images {
		if _, err := tx.Exec(ctx,
			"INSERT INTO product_images (product_id, url, position) VALUES ($1, $2, $3) ON CONFLICT (product_id, position) DO NOTHING",
			p.ID, url, i,
		); err != nil {
			return fmt.Errorf("insert image %d: %w", i, err)
		}
	}

	for i, v := range p.Variants {
		origMinor := v.OriginalPriceMinor
		if origMinor < v.PriceMinor {
			origMinor = v.PriceMinor
		}
		if _, err := tx.Exec(ctx, `
			INSERT INTO product_variants (
				sku_id, product_id, label, price_amount_minor, original_price_amount_minor, image_url, position
			) VALUES ($1, $2, $3, $4, $5, $6, $7)
			ON CONFLICT (sku_id) DO NOTHING
		`,
			v.SkuID, p.ID, v.Label, v.PriceMinor, origMinor, v.ImageURL, i,
		); err != nil {
			return fmt.Errorf("insert variant %d: %w", i, err)
		}
	}

	for i, detail := range p.Details {
		if _, err := tx.Exec(ctx,
			"INSERT INTO product_details (product_id, detail, position) VALUES ($1, $2, $3) ON CONFLICT (product_id, position) DO NOTHING",
			p.ID, detail, i,
		); err != nil {
			return fmt.Errorf("insert detail %d: %w", i, err)
		}
	}

	return nil
}
