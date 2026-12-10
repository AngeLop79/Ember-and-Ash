import { readFile } from "node:fs/promises";
import nextEnv from "@next/env";
import pg from "pg";

nextEnv.loadEnvConfig(process.cwd());
const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL });
if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL is required.");
const client = await pool.connect();
try {
  await client.query("BEGIN");
  await client.query(await readFile(new URL("../database/init.sql", import.meta.url), "utf8"));
  await client.query(await readFile(new URL("../database/migrations/20261022_customer_accounts.sql", import.meta.url), "utf8"));
  await client.query(await readFile(new URL("../database/migrations/20261022_cash_desk.sql", import.meta.url), "utf8"));
  await client.query(await readFile(new URL("../database/migrations/20261027_google_auth.sql", import.meta.url), "utf8"));
  await client.query(await readFile(new URL("../database/migrations/20261030_order_accessories.sql", import.meta.url), "utf8"));
  await client.query(await readFile(new URL("../database/migrations/20261120_pickup_time.sql", import.meta.url), "utf8"));
  await client.query(await readFile(new URL("../database/migrations/20261128_order_availability.sql", import.meta.url), "utf8"));
  await client.query(await readFile(new URL("../database/migrations/20261210_sumup_online_payments.sql", import.meta.url), "utf8"));
  await client.query("COMMIT");
  console.log("Database ready: accounts, Google login, order accessories, order numbers, cash desk, WhatsApp notifications, order availability and SumUp online payments.");
} catch (error) {
  await client.query("ROLLBACK");
  console.error("Database migration failed.", error);
  process.exitCode = 1;
} finally {
  client.release();
  await pool.end();
}
