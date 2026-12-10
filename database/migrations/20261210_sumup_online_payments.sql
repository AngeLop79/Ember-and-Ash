ALTER TABLE order_settings
  ADD COLUMN IF NOT EXISTS online_payments_enabled BOOLEAN NOT NULL DEFAULT FALSE;

ALTER TABLE orders
  ADD COLUMN IF NOT EXISTS online_payment_requested BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS sumup_checkout_id TEXT,
  ADD COLUMN IF NOT EXISTS sumup_checkout_url TEXT;

CREATE UNIQUE INDEX IF NOT EXISTS orders_sumup_checkout_id_idx
  ON orders (sumup_checkout_id)
  WHERE sumup_checkout_id IS NOT NULL;
