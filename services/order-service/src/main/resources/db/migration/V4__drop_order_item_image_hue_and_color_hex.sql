ALTER TABLE order_items
    DROP COLUMN IF EXISTS variant_color_hex,
    DROP COLUMN IF EXISTS image_hue;
