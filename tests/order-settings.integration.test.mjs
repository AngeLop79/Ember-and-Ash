import assert from "node:assert/strict";
import test from "node:test";
import { randomUUID } from "node:crypto";
import nextEnv from "@next/env";
import pg from "pg";

test("admin can pause orders and change the fulfillment date without changing order time", {
  skip: !process.env.TEST_ORDER_SETTINGS_BASE_URL,
  timeout: 30000,
}, async () => {
  nextEnv.loadEnvConfig(process.cwd());
  const base = process.env.TEST_ORDER_SETTINGS_BASE_URL.replace(/\/$/, "");
  const origin = new URL(base).origin;
  const adminKey = process.env.ADMIN_API_KEY;
  assert.ok(adminKey, "ADMIN_API_KEY is required for this integration test");

  const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL });
  const orderId = `settings-test-${randomUUID()}`;
  let originalSettings;
  let cookie;

  try {
    const login = await fetch(`${base}/api/admin/session`, {
      method: "POST",
      headers: { Origin: origin, "Content-Type": "application/json" },
      body: JSON.stringify({ key: adminKey }),
    });
    assert.equal(login.status, 200);
    cookie = login.headers.get("set-cookie")?.split(";")[0];
    assert.ok(cookie, "Admin login should set a session cookie");

    const settingsResponse = await fetch(`${base}/api/admin/order-settings`, {
      headers: { Cookie: cookie },
    });
    assert.equal(settingsResponse.status, 200);
    originalSettings = await settingsResponse.json();

    await pool.query(
      `INSERT INTO orders (
         id, customer_name, customer_phone, order_type, pickup_time,
         fulfillment_date, subtotal, delivery_fee, total, payment_method, created_at
       ) VALUES ($1, 'Settings Test', '+390000000000', 'pickup', '20:00',
         $2, 100, 0, 100, 'cash', '2026-11-26T17:22:45Z')`,
      [orderId, originalSettings.fulfillmentDate],
    );

    const changedDate = originalSettings.fulfillmentDate === "2026-12-13"
      ? "2026-12-14"
      : "2026-12-13";
    const update = await fetch(`${base}/api/admin/order-settings`, {
      method: "PATCH",
      headers: { Origin: origin, Cookie: cookie, "Content-Type": "application/json" },
      body: JSON.stringify({
        acceptingOrders: false,
        fulfillmentDate: changedDate,
        onlinePaymentsEnabled: true,
      }),
    });
    assert.equal(update.status, 200);
    assert.deepEqual(await update.json(), {
      acceptingOrders: false,
      fulfillmentDate: changedDate,
      onlinePaymentsEnabled: true,
      onlinePaymentsConfigured: Boolean(
        process.env.SUMUP_API_KEY && process.env.SUMUP_MERCHANT_CODE,
      ),
    });

    const blockedOrder = await fetch(`${base}/api/orders`, {
      method: "POST",
      headers: { Origin: origin, "Content-Type": "application/json" },
      body: "{}",
    });
    assert.equal(blockedOrder.status, 403);

    const rows = await pool.query(
      `SELECT to_char(fulfillment_date, 'YYYY-MM-DD') AS "fulfillmentDate",
         created_at AS "createdAt"
       FROM orders WHERE id = $1`,
      [orderId],
    );
    assert.equal(rows.rows[0].fulfillmentDate, changedDate);
    assert.equal(rows.rows[0].createdAt.toISOString(), "2026-11-26T17:22:45.000Z");
  } finally {
    if (originalSettings) {
      await pool.query("BEGIN");
      try {
        await pool.query(
          `UPDATE order_settings
           SET accepting_orders = $1, fulfillment_date = $2,
             online_payments_enabled = $3
           WHERE id = 1`,
          [
            originalSettings.acceptingOrders,
            originalSettings.fulfillmentDate,
            originalSettings.onlinePaymentsEnabled,
          ],
        );
        await pool.query(
          "UPDATE orders SET fulfillment_date = $1 WHERE id <> $2",
          [originalSettings.fulfillmentDate, orderId],
        );
        await pool.query("DELETE FROM orders WHERE id = $1", [orderId]);
        await pool.query("COMMIT");
      } catch (error) {
        await pool.query("ROLLBACK");
        throw error;
      }
    } else {
      await pool.query("DELETE FROM orders WHERE id = $1", [orderId]);
    }
    await pool.end();
  }
});
