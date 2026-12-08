-- Destructive rollback: this drops Phase 6 customer-commerce data.
-- Do not run after the Phase 6 tables have been used without an approved backup/restore plan.
DROP TABLE IF EXISTS notifications;
DROP TABLE IF EXISTS return_requests;
DROP TABLE IF EXISTS order_status_events;
DROP TABLE IF EXISTS coupon_redemptions;
DROP TABLE IF EXISTS coupons;
DROP TABLE IF EXISTS product_reviews;

ALTER TABLE orders
    DROP CONSTRAINT IF EXISTS ck_orders_subtotal_discount_nonnegative,
    DROP COLUMN IF EXISTS delivered_at,
    DROP COLUMN IF EXISTS coupon_code,
    DROP COLUMN IF EXISTS discount_amount,
    DROP COLUMN IF EXISTS subtotal_amount;
