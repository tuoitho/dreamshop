CREATE TABLE categories (
    id text PRIMARY KEY,
    name text NOT NULL,
    emoji text NOT NULL DEFAULT '📦',
    description text NOT NULL DEFAULT '',
    sort_order integer NOT NULL DEFAULT 0,
    is_active boolean NOT NULL DEFAULT true,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX categories_active_sort_idx ON categories (is_active, sort_order, id);

INSERT INTO categories (id, name, emoji, description, sort_order, is_active)
VALUES
    ('dien-thoai', 'Điện thoại', '📱', 'Smartphone chính hãng', 10, true),
    ('laptop', 'Laptop', '💻', 'Laptop văn phòng & gaming', 20, true),
    ('tai-nghe', 'Tai nghe', '🎧', 'Tai nghe không dây, chụp tai', 30, true),
    ('dong-ho', 'Đồng hồ', '⌚', 'Đồng hồ thông minh & cơ', 40, true),
    ('thoi-trang', 'Thời trang', '👕', 'Quần áo, giày dép', 50, true),
    ('gia-dung', 'Gia dụng', '🏠', 'Đồ dùng nhà bếp, nhà cửa', 60, true),
    ('lam-dep', 'Làm đẹp', '💄', 'Mỹ phẩm & chăm sóc da', 70, true),
    ('sach', 'Sách', '📚', 'Sách hay mỗi ngày', 80, true)
ON CONFLICT (id) DO NOTHING;

INSERT INTO categories (id, name, emoji, description, sort_order, is_active)
SELECT DISTINCT ON (p.category_id)
    p.category_id,
    COALESCE(NULLIF(BTRIM(p.category_name), ''), p.category_id),
    '📦',
    '',
    100,
    true
FROM products p
WHERE NOT EXISTS (SELECT 1 FROM categories c WHERE c.id = p.category_id)
ORDER BY p.category_id, p.updated_at DESC NULLS LAST;

ALTER TABLE products
    ADD CONSTRAINT products_category_id_fkey
    FOREIGN KEY (category_id) REFERENCES categories(id) ON DELETE RESTRICT;

ALTER TABLE products
    DROP COLUMN category_name;
