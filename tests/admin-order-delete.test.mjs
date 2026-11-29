import assert from "node:assert/strict";
import test from "node:test";
import { randomUUID } from "node:crypto";
import nextEnv from "@next/env";
import pg from "pg";

test("admin can delete an order and its dependent rows", {
  skip: !process.env.TEST_BASE_URL,
  timeout: 30000,
}, async () => {
  nextEnv.loadEnvConfig(process.cwd());
  const base = process.env.TEST_BASE_URL;
  const adminKey = process.env.ADMIN_API_KEY;
  assert.ok(adminKey, "ADMIN_API_KEY is required for this integration test");

  const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL });
  const orderId = `delete-test-${randomUUID()}`;
  const origin = new URL(base).origin;
  const orderUrl = `${base}/api/admin/orders/${encodeURIComponent(orderId)}`;

  try {
    await pool.query(
      `INSERT INTO orders (
         id, customer_name, customer_phone, order_type, subtotal,
         delivery_fee, total, payment_method
       ) VALUES ($1, 'Delete Test', '+390000000000', 'pickup', 100, 0, 100, 'cash')`,
      [orderId],
    );
    await pool.query(
      `INSERT INTO order_items (order_id, menu_item_id, name, unit_price, quantity)
       VALUES ($1, '1', 'Delete Test Item', 100, 1)`,
      [orderId],
    );
    await pool.query(
      `INSERT INTO order_notifications (order_id, recipient, parameters)
       VALUES ($1, '+390000000000', '{}'::jsonb)`,
      [orderId],
    );

    const unauthorized = await fetch(orderUrl, { method: "DELETE" });
    assert.equal(unauthorized.status, 401);

    const login = await fetch(`${base}/api/admin/session`, {
      method: "POST",
      headers: { Origin: origin, "Content-Type": "application/json" },
      body: JSON.stringify({ key: adminKey }),
    });
    assert.equal(login.status, 200);
    const cookie = login.headers.get("set-cookie")?.split(";")[0];
    assert.ok(cookie, "Admin login should set a session cookie");

    const response = await fetch(orderUrl, {
      method: "DELETE",
      headers: { Origin: origin, Cookie: cookie },
    });
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { deleted: true });

    const remaining = await pool.query(
      `SELECT
         (SELECT COUNT(*) FROM orders WHERE id = $1)::int AS orders,
         (SELECT COUNT(*) FROM order_items WHERE order_id = $1)::int AS items,
         (SELECT COUNT(*) FROM order_notifications WHERE order_id = $1)::int AS notifications`,
      [orderId],
    );
    assert.deepEqual(remaining.rows[0], {
      orders: 0,
      items: 0,
      notifications: 0,
    });

    const missing = await fetch(orderUrl, {
      method: "DELETE",
      headers: { Origin: origin, Cookie: cookie },
    });
    assert.equal(missing.status, 404);
  } finally {
    await pool.query("DELETE FROM orders WHERE id = $1", [orderId]);
    await pool.end();
  }
});
