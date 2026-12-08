ALTER TABLE orders
    ADD COLUMN IF NOT EXISTS subtotal_amount NUMERIC(10, 2) NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS discount_amount NUMERIC(10, 2) NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS coupon_code VARCHAR(32) NULL,
    ADD COLUMN IF NOT EXISTS delivered_at TIMESTAMPTZ NULL;

UPDATE orders
SET subtotal_amount = total_amount
WHERE subtotal_amount = 0
  AND discount_amount = 0
  AND coupon_code IS NULL;

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conname = 'ck_orders_subtotal_discount_nonnegative'
          AND conrelid = 'orders'::regclass
    ) THEN
        ALTER TABLE orders
            ADD CONSTRAINT ck_orders_subtotal_discount_nonnegative
            CHECK (
                subtotal_amount >= 0
                AND discount_amount >= 0
                AND discount_amount <= subtotal_amount
            );
    END IF;
END;
$$;

CREATE TABLE IF NOT EXISTS product_reviews (
    id SERIAL PRIMARY KEY,
    product_id INTEGER NOT NULL
        REFERENCES products(id) ON DELETE CASCADE,
    user_id INTEGER NOT NULL
        REFERENCES users(id) ON DELETE CASCADE,
    order_item_id INTEGER NOT NULL
        REFERENCES order_items(id) ON DELETE RESTRICT,
    rating INTEGER NOT NULL,
    body TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT ck_product_reviews_rating
        CHECK (rating BETWEEN 1 AND 5),
    CONSTRAINT ck_product_reviews_body_length
        CHECK (length(trim(body)) BETWEEN 1 AND 2000),
    CONSTRAINT uq_product_reviews_user_product
        UNIQUE (user_id, product_id)
);

CREATE INDEX IF NOT EXISTS ix_product_reviews_product_created
    ON product_reviews (product_id, created_at);

CREATE TABLE IF NOT EXISTS coupons (
    id SERIAL PRIMARY KEY,
    code VARCHAR(32) NOT NULL,
    discount_type VARCHAR(12) NOT NULL,
    discount_value NUMERIC(10, 2) NOT NULL,
    minimum_subtotal NUMERIC(10, 2) NOT NULL DEFAULT 0,
    starts_at TIMESTAMPTZ NOT NULL,
    expires_at TIMESTAMPTZ NULL,
    max_redemptions INTEGER NULL,
    per_customer_limit INTEGER NOT NULL DEFAULT 1,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_by_admin_id INTEGER NULL
        REFERENCES users(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT ck_coupons_code_format
        CHECK (code = upper(code) AND length(code) BETWEEN 3 AND 32),
    CONSTRAINT ck_coupons_discount_type
        CHECK (discount_type IN ('fixed', 'percentage')),
    CONSTRAINT ck_coupons_discount_value_positive
        CHECK (discount_value > 0),
    CONSTRAINT ck_coupons_percentage_max
        CHECK (discount_type != 'percentage' OR discount_value <= 100),
    CONSTRAINT ck_coupons_minimum_subtotal
        CHECK (minimum_subtotal >= 0),
    CONSTRAINT ck_coupons_max_redemptions
        CHECK (max_redemptions IS NULL OR max_redemptions > 0),
    CONSTRAINT ck_coupons_per_customer_limit
        CHECK (per_customer_limit > 0),
    CONSTRAINT ck_coupons_expiry_after_start
        CHECK (expires_at IS NULL OR expires_at > starts_at)
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_coupons_code_ci
    ON coupons (lower(code));

CREATE TABLE IF NOT EXISTS coupon_redemptions (
    id SERIAL PRIMARY KEY,
    coupon_id INTEGER NOT NULL
        REFERENCES coupons(id) ON DELETE RESTRICT,
    user_id INTEGER NOT NULL
        REFERENCES users(id) ON DELETE RESTRICT,
    order_id INTEGER NOT NULL
        REFERENCES orders(id) ON DELETE RESTRICT,
    discount_amount NUMERIC(10, 2) NOT NULL,
    status VARCHAR(16) NOT NULL DEFAULT 'reserved',
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT uq_coupon_redemptions_order UNIQUE (order_id),
    CONSTRAINT ck_coupon_redemptions_status
        CHECK (status IN ('reserved', 'redeemed')),
    CONSTRAINT ck_coupon_redemptions_discount_positive
        CHECK (discount_amount > 0)
);

CREATE INDEX IF NOT EXISTS ix_coupon_redemptions_coupon_user
    ON coupon_redemptions (coupon_id, user_id);

CREATE TABLE IF NOT EXISTS order_status_events (
    id SERIAL PRIMARY KEY,
    order_id INTEGER NOT NULL
        REFERENCES orders(id) ON DELETE CASCADE,
    previous_status VARCHAR(30) NULL,
    new_status VARCHAR(30) NOT NULL,
    actor_user_id INTEGER NULL
        REFERENCES users(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT ck_order_status_events_new_status
        CHECK (
            new_status IN (
                'pending', 'processing', 'shipped', 'delivered', 'cancelled'
            )
        )
);

CREATE INDEX IF NOT EXISTS ix_order_status_events_order_time
    ON order_status_events (order_id, created_at);

CREATE TABLE IF NOT EXISTS return_requests (
    id SERIAL PRIMARY KEY,
    order_id INTEGER NOT NULL
        REFERENCES orders(id) ON DELETE RESTRICT,
    user_id INTEGER NOT NULL
        REFERENCES users(id) ON DELETE RESTRICT,
    reason VARCHAR(80) NOT NULL,
    details TEXT NOT NULL,
    rejection_reason TEXT NULL,
    status VARCHAR(20) NOT NULL DEFAULT 'pending',
    decided_by_admin_id INTEGER NULL
        REFERENCES users(id) ON DELETE SET NULL,
    payment_refund_id INTEGER NULL UNIQUE
        REFERENCES payment_refunds(id) ON DELETE RESTRICT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    decided_at TIMESTAMPTZ NULL,
    CONSTRAINT ck_return_requests_reason_length
        CHECK (length(trim(reason)) BETWEEN 3 AND 80),
    CONSTRAINT ck_return_requests_details_length
        CHECK (length(trim(details)) BETWEEN 10 AND 2000),
    CONSTRAINT ck_return_requests_status
        CHECK (
            status IN (
                'pending', 'refund_pending', 'refunded', 'refund_failed',
                'rejected'
            )
        )
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_return_requests_active_order
    ON return_requests (order_id)
    WHERE status <> 'rejected';

CREATE INDEX IF NOT EXISTS ix_return_requests_status_created
    ON return_requests (status, created_at);

CREATE TABLE IF NOT EXISTS notifications (
    id SERIAL PRIMARY KEY,
    user_id INTEGER NOT NULL
        REFERENCES users(id) ON DELETE CASCADE,
    category VARCHAR(16) NOT NULL,
    title VARCHAR(120) NOT NULL,
    body VARCHAR(500) NOT NULL,
    order_id INTEGER NULL
        REFERENCES orders(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    read_at TIMESTAMPTZ NULL,
    CONSTRAINT ck_notifications_category
        CHECK (category IN ('order', 'return', 'refund'))
);

CREATE INDEX IF NOT EXISTS ix_notifications_user_created
    ON notifications (user_id, created_at);
