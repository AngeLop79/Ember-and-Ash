CREATE TABLE IF NOT EXISTS order_settings (
  id SMALLINT PRIMARY KEY CHECK (id = 1),
  accepting_orders BOOLEAN NOT NULL DEFAULT TRUE,
  fulfillment_date DATE NOT NULL DEFAULT '2026-12-12'
);

INSERT INTO order_settings (id, accepting_orders, fulfillment_date)
VALUES (1, TRUE, '2026-12-12')
ON CONFLICT (id) DO NOTHING;

ALTER TABLE orders ADD COLUMN IF NOT EXISTS fulfillment_date DATE;

UPDATE orders
SET fulfillment_date = (
  SELECT fulfillment_date FROM order_settings WHERE id = 1
)
WHERE fulfillment_date IS NULL;

ALTER TABLE orders ALTER COLUMN fulfillment_date SET DEFAULT '2026-12-12';
ALTER TABLE orders ALTER COLUMN fulfillment_date SET NOT NULL;
