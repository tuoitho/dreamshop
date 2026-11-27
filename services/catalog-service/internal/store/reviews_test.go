package store

import (
	"context"
	"errors"
	"fmt"
	"math"
	"sync"
	"testing"
	"time"

	"ecommerce.local/catalog-service/internal/domain"
)

func TestReviewsStoreIntegration(t *testing.T) {
	pool := isolatedStorePool(t, "catalog_reviews_integration_test")
	ctx := context.Background()

	if err := Migrate(ctx, pool); err != nil {
		t.Fatalf("migrate: %v", err)
	}
	if err := Seed(ctx, pool); err != nil {
		t.Fatalf("seed: %v", err)
	}

	s := New(pool)
	const productID = "dt-1"
	const userA = "user-review-a"
	const userB = "user-review-b"
	const orderA = "ord-review-a"
	const orderB = "ord-review-b"

	// 1. Unpurchased user cannot review.
	if _, _, err := s.CreateReview(ctx, domain.CreateReviewInput{
		UserID:    userA,
		ProductID: productID,
		OrderID:   orderA,
		Rating:    5,
		Comment:   "Not bought yet",
	}, 24*time.Hour); !errors.Is(err, domain.ErrReviewNotEligible) {
		t.Fatalf("expected ErrReviewNotEligible, got %v", err)
	}

	// 2. RecordDeliveredOrder is idempotent, unlocks eligibility, and increments sold_count.
	deliveredAt := time.Now().UTC().Truncate(time.Second)
	itemsA := []domain.DeliveredOrderItem{
		{ProductID: productID, SkuID: "dt-1-v1", VariantLabel: "256GB", Quantity: 2},
		{ProductID: productID, SkuID: "dt-1-v2", VariantLabel: "512GB", Quantity: 1},
	}
	itemsB := []domain.DeliveredOrderItem{
		{ProductID: productID, SkuID: "dt-1-v1", VariantLabel: "256GB", Quantity: 4},
	}
	items := itemsA
	if err := s.RecordDeliveredOrder(ctx, "evt-del-a", orderA, "ORD-A", userA, "Customer A", deliveredAt, itemsA); err != nil {
		t.Fatalf("record delivered order A: %v", err)
	}
	if err := s.RecordDeliveredOrder(ctx, "evt-del-a", orderA, "ORD-A", userA, "Customer A", deliveredAt, itemsA); err != nil {
		t.Fatalf("duplicate record delivered order A: %v", err)
	}
	// Redelivery with a different event_id for the same order_id must not double-count sold_count.
	if err := s.RecordDeliveredOrder(ctx, "evt-del-a-retry", orderA, "ORD-A", userA, "Customer A", deliveredAt, itemsA); err != nil {
		t.Fatalf("redelivered order A with new event id: %v", err)
	}
	if err := s.RecordDeliveredOrder(ctx, "evt-del-b", orderB, "ORD-B", userB, "Customer B", deliveredAt, itemsB); err != nil {
		t.Fatalf("record delivered order B: %v", err)
	}
	// Non-positive quantity must not corrupt sold_count.
	if err := s.RecordDeliveredOrder(ctx, "evt-del-zero", "ord-zero", "ORD-Z", userB, "Customer B", deliveredAt, []domain.DeliveredOrderItem{
		{ProductID: productID, SkuID: "dt-1-v1", VariantLabel: "256GB", Quantity: 0},
		{ProductID: productID, SkuID: "dt-1-v2", VariantLabel: "512GB", Quantity: -3},
	}); err != nil {
		t.Fatalf("record delivered order with non-positive quantity: %v", err)
	}
	prodAfterDelivery, err := s.GetByID(ctx, productID)
	if err != nil {
		t.Fatalf("get product after delivery: %v", err)
	}
	if prodAfterDelivery.SoldCount != 7 {
		t.Fatalf("expected sold_count=7 after idempotent deliveries (2+1+4), got %d", prodAfterDelivery.SoldCount)
	}

	elig, err := s.GetReviewEligibility(ctx, userA, productID)
	if err != nil {
		t.Fatalf("get eligibility: %v", err)
	}
	if !elig.CanReview || len(elig.EligibleOrders) != 1 || elig.EligibleOrders[0].Reviewed {
		t.Fatalf("expected 1 unreviewed eligible order, got %+v", elig)
	}

	// 3. Create pending review media asset and attach it on review creation.
	uploadID, err := domain.NewUUIDv4()
	if err != nil {
		t.Fatalf("new uuid: %v", err)
	}
	imgURL := "http://localhost:9000/product-media/reviews/2026/11/" + uploadID + ".png"
	expiresAt := time.Now().UTC().Add(24 * time.Hour)
	if err := s.CreateMediaAsset(ctx, &domain.MediaAsset{
		ID:          uploadID,
		Bucket:      "product-media",
		ObjectKey:   "reviews/2026/11/" + uploadID + ".png",
		PublicURL:   imgURL,
		MediaType:   domain.MediaTypeImage,
		ContentType: "image/png",
		SizeBytes:   1024,
		Status:      domain.MediaStatusPending,
		UploadedBy:  userA,
		ExpiresAt:   &expiresAt,
	}); err != nil {
		t.Fatalf("create media asset: %v", err)
	}

	revA, sumA, err := s.CreateReview(ctx, domain.CreateReviewInput{
		UserID:    userA,
		ProductID: productID,
		OrderID:   orderA,
		Rating:    5,
		Comment:   "Rat hai long",
		Images:    []string{imgURL},
	}, 24*time.Hour)
	if err != nil {
		t.Fatalf("create review A: %v", err)
	}
	if revA.AuthorName != "Customer A" || sumA.TotalReviews != 1 || math.Abs(sumA.AverageRating-5.0) > 0.001 {
		t.Fatalf("unexpected review A / summary: rev=%+v sum=%+v", revA, sumA)
	}

	// Duplicate review on same (user, order, product) is rejected.
	if _, _, err := s.CreateReview(ctx, domain.CreateReviewInput{
		UserID:    userA,
		ProductID: productID,
		OrderID:   orderA,
		Rating:    4,
	}, 24*time.Hour); !errors.Is(err, domain.ErrReviewAlreadyExists) {
		t.Fatalf("expected ErrReviewAlreadyExists, got %v", err)
	}

	// Second user adds a 3-star review -> product average becomes 4.0, count 2.
	revB, sumB, err := s.CreateReview(ctx, domain.CreateReviewInput{
		UserID:     userB,
		ProductID:  productID,
		OrderID:    orderB,
		AuthorName: "Custom Name B",
		Rating:     3,
		Comment:    "Tam on",
	}, 24*time.Hour)
	if err != nil {
		t.Fatalf("create review B: %v", err)
	}
	if sumB.TotalReviews != 2 || math.Abs(sumB.AverageRating-4.0) > 0.001 {
		t.Fatalf("expected avg 4.0 count 2, got %+v", sumB)
	}

	// Product row itself is updated atomically.
	prod, err := s.GetByID(ctx, productID)
	if err != nil {
		t.Fatalf("get product: %v", err)
	}
	if prod.ReviewCount != 2 || math.Abs(prod.Rating-4.0) > 0.001 {
		t.Fatalf("expected products.rating=4.0 review_count=2, got rating=%v count=%d", prod.Rating, prod.ReviewCount)
	}

	// 4. Hiding review B excludes it from public rating -> back to 5.0, count 1.
	hiddenB, err := s.SetReviewVisibility(ctx, revB.ID, "admin-1", true, "Noi dung khong phu hop")
	if err != nil || !hiddenB.Hidden {
		t.Fatalf("set hidden failed: rev=%+v err=%v", hiddenB, err)
	}
	prodAfterHide, err := s.GetByID(ctx, productID)
	if err != nil {
		t.Fatalf("get product after hide: %v", err)
	}
	if prodAfterHide.ReviewCount != 1 || math.Abs(prodAfterHide.Rating-5.0) > 0.001 {
		t.Fatalf("expected rating=5.0 count=1 after hide, got rating=%v count=%d", prodAfterHide.Rating, prodAfterHide.ReviewCount)
	}

	// Restoring review B recalculates product rating back to 4.0, count 2.
	restoredB, err := s.SetReviewVisibility(ctx, revB.ID, "admin-1", false, "")
	if err != nil || restoredB.Hidden || restoredB.HiddenReason != "" {
		t.Fatalf("restore failed: rev=%+v err=%v", restoredB, err)
	}
	prodAfterRestore, err := s.GetByID(ctx, productID)
	if err != nil {
		t.Fatalf("get product after restore: %v", err)
	}
	if prodAfterRestore.ReviewCount != 2 || math.Abs(prodAfterRestore.Rating-4.0) > 0.001 {
		t.Fatalf("expected rating=4.0 count=2 after restore, got rating=%v count=%d", prodAfterRestore.Rating, prodAfterRestore.ReviewCount)
	}
	// Hide B again before testing A's own update/delete.
	if _, err := s.SetReviewVisibility(ctx, revB.ID, "admin-1", true, "Re-hidden"); err != nil {
		t.Fatalf("re-hide B: %v", err)
	}

	// 5. Admin reply succeeds once; subsequent replies or blank clears are rejected.
	if _, err := s.ReplyProductReview(ctx, revA.ID, "admin-1", "   "); err == nil {
		t.Fatal("expected blank admin reply to fail")
	}
	repliedA, err := s.ReplyProductReview(ctx, revA.ID, "admin-1", "Cam on quy khach!")
	if err != nil || repliedA.AdminReply != "Cam on quy khach!" || repliedA.AdminRepliedAt == nil {
		t.Fatalf("reply failed: rev=%+v err=%v", repliedA, err)
	}
	if _, err := s.ReplyProductReview(ctx, revA.ID, "admin-1", "Phan hoi lan 2"); !errors.Is(err, domain.ErrReviewAlreadyReplied) {
		t.Fatalf("expected ErrReviewAlreadyReplied on second reply, got %v", err)
	}
	adminRes, err := s.ListAdminReviews(ctx, domain.AdminReviewFilter{Status: domain.AdminReviewStatusHidden})
	if err != nil || adminRes.TotalItems != 1 || adminRes.VisibleCount != 1 || adminRes.HiddenCount != 1 {
		t.Fatalf("unexpected admin list: %+v err=%v", adminRes, err)
	}

	// 6. Another user cannot update or delete review A.
	if _, _, err := s.UpdateReview(ctx, domain.UpdateReviewInput{UserID: userB, ReviewID: revA.ID, Rating: 1}, 24*time.Hour); !errors.Is(err, domain.ErrReviewForbidden) {
		t.Fatalf("expected ErrReviewForbidden on update, got %v", err)
	}

	// Owner updates review A once -> edit_count becomes 1, products.rating becomes 4.0.
	if revA.EditCount != 0 {
		t.Fatalf("expected initial edit_count=0, got %d", revA.EditCount)
	}
	updatedA, sumAfterUpdate, err := s.UpdateReview(ctx, domain.UpdateReviewInput{
		UserID:   userA,
		ReviewID: revA.ID,
		Rating:   4,
		Comment:  "Cap nhat sau 1 tuan",
		Images:   []string{imgURL},
	}, 24*time.Hour)
	if err != nil || updatedA.Rating != 4 || updatedA.EditCount != 1 || sumAfterUpdate.TotalReviews != 1 || math.Abs(sumAfterUpdate.AverageRating-4.0) > 0.001 {
		t.Fatalf("update review A failed: rev=%+v sum=%+v err=%v", updatedA, sumAfterUpdate, err)
	}

	// Second edit by owner is rejected with ErrReviewEditLimitReached.
	if _, _, err := s.UpdateReview(ctx, domain.UpdateReviewInput{
		UserID:   userA,
		ReviewID: revA.ID,
		Rating:   2,
		Comment:  "Thu sua lan 2",
	}, 24*time.Hour); !errors.Is(err, domain.ErrReviewEditLimitReached) {
		t.Fatalf("expected ErrReviewEditLimitReached on second edit, got %v", err)
	}

	// 7. Deleting review A orphans its attached media asset, resets visible product rating to 0/0,
	// and does NOT re-enable review eligibility for the consumed order.
	_, sumAfterDel, err := s.DeleteReview(ctx, userA, revA.ID, 24*time.Hour)
	if err != nil {
		t.Fatalf("delete review A: %v", err)
	}
	if sumAfterDel.TotalReviews != 0 || sumAfterDel.AverageRating != 0 {
		t.Fatalf("expected 0 reviews after deleting visible review, got %+v", sumAfterDel)
	}
	eligAfterDel, err := s.GetReviewEligibility(ctx, userA, productID)
	if err != nil {
		t.Fatalf("get eligibility after delete: %v", err)
	}
	if eligAfterDel.CanReview || len(eligAfterDel.EligibleOrders) != 1 || !eligAfterDel.EligibleOrders[0].Reviewed {
		t.Fatalf("expected orderA to remain consumed after delete, got %+v", eligAfterDel)
	}
	if _, _, err := s.CreateReview(ctx, domain.CreateReviewInput{
		UserID:    userA,
		ProductID: productID,
		OrderID:   orderA,
		Rating:    5,
		Comment:   "Bypass attempt",
	}, 24*time.Hour); !errors.Is(err, domain.ErrReviewAlreadyExists) {
		t.Fatalf("expected ErrReviewAlreadyExists when re-reviewing consumed order, got %v", err)
	}
	var assetStatus string
	if err := pool.QueryRow(ctx, `SELECT status FROM product_media_assets WHERE id = $1::uuid`, uploadID).Scan(&assetStatus); err != nil {
		t.Fatalf("query media status: %v", err)
	}
	if assetStatus != domain.MediaStatusOrphaned {
		t.Fatalf("expected media asset status ORPHANED after review delete, got %q", assetStatus)
	}

	// 8. Another user cannot hijack userA's ORPHANED review image.
	if err := s.RecordDeliveredOrder(ctx, "evt-del-c", "ord-review-c", "ORD-C", "user-review-c", "Customer C", deliveredAt, items); err != nil {
		t.Fatalf("record delivered order C: %v", err)
	}
	if _, _, err := s.CreateReview(ctx, domain.CreateReviewInput{
		UserID:    "user-review-c",
		ProductID: productID,
		OrderID:   "ord-review-c",
		Rating:    5,
		Images:    []string{imgURL},
	}, 24*time.Hour); !errors.Is(err, domain.ErrMediaAlreadyAttached) {
		t.Fatalf("expected ErrMediaAlreadyAttached when hijacking another user's orphaned image, got %v", err)
	}

	// 9. Concurrent review creations serialize via products FOR UPDATE with zero lost updates.
	const workers = 6
	for i := range workers {
		uid := fmt.Sprintf("conc-user-%d", i)
		oid := fmt.Sprintf("conc-ord-%d", i)
		if err := s.RecordDeliveredOrder(ctx, fmt.Sprintf("evt-conc-%d", i), oid, fmt.Sprintf("ORD-C%d", i), uid, uid, deliveredAt, items); err != nil {
			t.Fatalf("seed concurrent order %d: %v", i, err)
		}
	}
	var wg sync.WaitGroup
	errCh := make(chan error, workers)
	for i := range workers {
		wg.Add(1)
		go func(idx int) {
			defer wg.Done()
			rating := int32(4)
			if idx%2 == 0 {
				rating = 5
			}
			_, _, createErr := s.CreateReview(ctx, domain.CreateReviewInput{
				UserID:    fmt.Sprintf("conc-user-%d", idx),
				ProductID: productID,
				OrderID:   fmt.Sprintf("conc-ord-%d", idx),
				Rating:    rating,
				Comment:   "Concurrent check",
			}, 24*time.Hour)
			if createErr != nil {
				errCh <- createErr
			}
		}(i)
	}
	wg.Wait()
	close(errCh)
	for err := range errCh {
		t.Fatalf("concurrent CreateReview failed: %v", err)
	}
	finalProd, err := s.GetByID(ctx, productID)
	if err != nil {
		t.Fatalf("get final product: %v", err)
	}
	// 3 reviews of 5 stars + 3 reviews of 4 stars = 4.5 average, 6 visible reviews.
	if finalProd.ReviewCount != workers || math.Abs(finalProd.Rating-4.5) > 0.001 {
		t.Fatalf("lost update detected under concurrency: got rating=%v count=%d, want rating=4.5 count=%d", finalProd.Rating, finalProd.ReviewCount, workers)
	}
}

func TestMigration000009ReconcilesProductMetrics(t *testing.T) {
	pool := isolatedStorePool(t, "catalog_reconcile_metrics_test")
	ctx := context.Background()

	// Apply migrations up through 000008 first to simulate an existing database
	// with stale seeded product metrics.
	if _, err := pool.Exec(ctx, `
		CREATE TABLE IF NOT EXISTS schema_migrations (
			version text primary key,
			applied_at timestamptz not null default now()
		)`); err != nil {
		t.Fatalf("create schema_migrations: %v", err)
	}
	preVersions := []string{
		"000001_create_products",
		"000002_product_soft_delete_and_variant_label",
		"000003_add_admin_catalog_and_media",
		"000004_add_media_sweep_lease",
		"000005_add_variant_sku_and_pricing",
		"000006_add_product_version",
		"000007_add_product_reviews",
		"000008_create_categories",
	}
	for _, v := range preVersions {
		body, err := migrationsFS.ReadFile("migrations/" + v + ".up.sql")
		if err != nil {
			t.Fatalf("read migration %s: %v", v, err)
		}
		if err := applyMigration(ctx, pool, v, string(body)); err != nil {
			t.Fatalf("apply migration %s: %v", v, err)
		}
	}

	// Insert two products with fabricated seed metrics.
	if _, err := pool.Exec(ctx, `
		INSERT INTO products (
			id, name, short_description, description, brand, category_id,
			price_amount_minor, original_price_amount_minor, max_price_amount_minor,
			rating, review_count, sold_count, emoji
		) VALUES
			('ld-2', 'Sunscreen', '', 'desc', 'GlowLab', 'lam-dep', 329000, 399000, 329000, 4.8, 5678, 30400, '🧴'),
			('dt-1', 'Phone', '', 'desc', 'Nova', 'dien-thoai', 18990000, 21990000, 18990000, 4.9, 1284, 2310, '📱')
	`); err != nil {
		t.Fatalf("insert stale products: %v", err)
	}

	// dt-1 has three delivered orders: two already reviewed (one visible 4-star, one hidden 1-star) and one unreviewed.
	if _, err := pool.Exec(ctx, `
		INSERT INTO review_eligibilities (order_id, order_code, user_id, product_id, delivered_at) VALUES
			('ord-1', 'ORD-1', 'u1', 'dt-1', now()),
			('ord-2', 'ORD-2', 'u2', 'dt-1', now()),
			('ord-3', 'ORD-3', 'u3', 'dt-1', now())
	`); err != nil {
		t.Fatalf("insert review_eligibilities: %v", err)
	}
	if _, err := pool.Exec(ctx, `
		INSERT INTO product_reviews (id, product_id, user_id, order_id, author_name, rating, comment, hidden) VALUES
			('11111111-1111-4111-8111-111111111111', 'dt-1', 'u1', 'ord-1', 'U1', 4, 'Good', false),
			('22222222-2222-4222-8222-222222222222', 'dt-1', 'u2', 'ord-2', 'U2', 1, 'Spam', true)
	`); err != nil {
		t.Fatalf("insert product_reviews: %v", err)
	}

	// Running Migrate applies 000009..000011 and reconciles metrics + backfills review_consumed.
	if err := Migrate(ctx, pool); err != nil {
		t.Fatalf("Migrate(000009..000011): %v", err)
	}

	s := New(pool)
	ld2, err := s.GetByID(ctx, "ld-2")
	if err != nil {
		t.Fatalf("GetByID(ld-2): %v", err)
	}
	if ld2.Rating != 0 || ld2.ReviewCount != 0 || ld2.SoldCount != 0 {
		t.Fatalf("expected ld-2 metrics reconciled to 0/0/0, got rating=%v reviewCount=%d soldCount=%d",
			ld2.Rating, ld2.ReviewCount, ld2.SoldCount)
	}

	dt1, err := s.GetByID(ctx, "dt-1")
	if err != nil {
		t.Fatalf("GetByID(dt-1): %v", err)
	}
	if math.Abs(dt1.Rating-4.0) > 0.001 || dt1.ReviewCount != 1 || dt1.SoldCount != 3 {
		t.Fatalf("expected dt-1 metrics reconciled to 4.0/1/3, got rating=%v reviewCount=%d soldCount=%d",
			dt1.Rating, dt1.ReviewCount, dt1.SoldCount)
	}

	// Verify 000011 backfilled review_consumed = true only for reviewed orders.
	var ord1Consumed, ord2Consumed, ord3Consumed bool
	if err := pool.QueryRow(ctx, `SELECT review_consumed FROM review_eligibilities WHERE order_id = 'ord-1' AND product_id = 'dt-1'`).Scan(&ord1Consumed); err != nil {
		t.Fatalf("query ord-1 review_consumed: %v", err)
	}
	if err := pool.QueryRow(ctx, `SELECT review_consumed FROM review_eligibilities WHERE order_id = 'ord-2' AND product_id = 'dt-1'`).Scan(&ord2Consumed); err != nil {
		t.Fatalf("query ord-2 review_consumed: %v", err)
	}
	if err := pool.QueryRow(ctx, `SELECT review_consumed FROM review_eligibilities WHERE order_id = 'ord-3' AND product_id = 'dt-1'`).Scan(&ord3Consumed); err != nil {
		t.Fatalf("query ord-3 review_consumed: %v", err)
	}
	if !ord1Consumed || !ord2Consumed || ord3Consumed {
		t.Fatalf("expected review_consumed backfill (ord1=true, ord2=true, ord3=false), got (%v, %v, %v)",
			ord1Consumed, ord2Consumed, ord3Consumed)
	}
}
