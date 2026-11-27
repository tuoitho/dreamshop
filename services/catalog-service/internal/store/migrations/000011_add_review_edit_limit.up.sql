ALTER TABLE product_reviews
    ADD COLUMN IF NOT EXISTS edit_count smallint NOT NULL DEFAULT 0
        CHECK (edit_count >= 0 AND edit_count <= 1);

ALTER TABLE review_eligibilities
    ADD COLUMN IF NOT EXISTS review_consumed boolean NOT NULL DEFAULT false;

UPDATE review_eligibilities e
SET review_consumed = true
WHERE EXISTS (
    SELECT 1
    FROM product_reviews r
    WHERE r.order_id = e.order_id
      AND r.product_id = e.product_id
      AND r.user_id = e.user_id
);
