CREATE TABLE IF NOT EXISTS wishlists (
    id SERIAL PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    name VARCHAR(80) NOT NULL,
    is_default BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT ck_wishlists_name_length
        CHECK (length(btrim(name)) BETWEEN 1 AND 80)
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_wishlists_user_name_ci
    ON wishlists (user_id, lower(name));

CREATE UNIQUE INDEX IF NOT EXISTS uq_wishlists_default_per_user
    ON wishlists (user_id)
    WHERE is_default = TRUE;

CREATE INDEX IF NOT EXISTS ix_wishlists_user_updated_at
    ON wishlists (user_id, updated_at);

CREATE TABLE IF NOT EXISTS wishlist_items (
    id SERIAL PRIMARY KEY,
    wishlist_id INTEGER NOT NULL
        REFERENCES wishlists(id) ON DELETE CASCADE,
    product_id INTEGER NOT NULL
        REFERENCES products(id) ON DELETE CASCADE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT uq_wishlist_items_wishlist_product
        UNIQUE (wishlist_id, product_id),
    CONSTRAINT ck_wishlist_items_product_id_positive
        CHECK (product_id > 0)
);

CREATE INDEX IF NOT EXISTS ix_wishlist_items_wishlist_created_at
    ON wishlist_items (wishlist_id, created_at);

CREATE INDEX IF NOT EXISTS ix_wishlist_items_product_id
    ON wishlist_items (product_id);
