CREATE TABLE IF NOT EXISTS public.razorpay_webhook_events (
    event_id VARCHAR(255) PRIMARY KEY,
    event_type VARCHAR(80) NOT NULL,
    razorpay_order_id VARCHAR(100) NULL,
    payment_id VARCHAR(100) NULL,
    manual_review_required BOOLEAN NOT NULL DEFAULT FALSE,
    review_reason TEXT NULL,
    received_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS ix_razorpay_webhook_events_order
    ON public.razorpay_webhook_events (razorpay_order_id);

CREATE INDEX IF NOT EXISTS ix_razorpay_webhook_events_review
    ON public.razorpay_webhook_events (manual_review_required)
    WHERE manual_review_required = TRUE;

CREATE UNIQUE INDEX IF NOT EXISTS uq_razorpay_webhook_events_capture_payment
    ON public.razorpay_webhook_events (payment_id)
    WHERE payment_id IS NOT NULL
      AND event_type = 'payment.captured';
