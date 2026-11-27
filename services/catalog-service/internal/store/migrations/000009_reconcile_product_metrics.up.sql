-- Reconcile product rating, review_count, and sold_count against live catalog tables.
UPDATE products p
SET rating = COALESCE(r.avg_rating, 0),
    review_count = COALESCE(r.review_count, 0),
    sold_count = COALESCE(e.delivered_orders, 0),
    updated_at = now()
FROM (SELECT id FROM products) base
LEFT JOIN (
    SELECT product_id,
           ROUND(AVG(rating)::numeric, 1)::real AS avg_rating,
           COUNT(*)::bigint AS review_count
    FROM product_reviews
    WHERE hidden = false
    GROUP BY product_id
) r ON r.product_id = base.id
LEFT JOIN (
    SELECT product_id,
           COUNT(*)::bigint AS delivered_orders
    FROM review_eligibilities
    GROUP BY product_id
) e ON e.product_id = base.id
WHERE p.id = base.id;
