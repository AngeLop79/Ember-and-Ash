import type { PoolClient } from "pg";
import { getCustomer } from "@/lib/customerAuth";
import { getDb } from "@/lib/db";
import { getOrderSettings } from "@/lib/orderSettings";
import { isSameOrigin } from "@/lib/requestOrigin";
import {
  confirmSumUpCheckout,
  createSumUpCheckout,
  getSumUpCheckout,
  SumUpError,
  sumUpIsConfigured,
  validateSumUpCheckout,
} from "@/lib/sumup";

export const runtime = "nodejs";
const noStore = { "Cache-Control": "no-store" };

type RouteContext = { params: Promise<{ id: string }> };

async function getOwner() {
  const user = await getCustomer();
  if (!user) return null;
  return user;
}

export async function POST(request: Request, { params }: RouteContext) {
  if (!isSameOrigin(request)) {
    return Response.json({ error: "Origine non valida." }, { status: 403, headers: noStore });
  }
  const user = await getOwner();
  if (!user) {
    return Response.json({ error: "Accedi prima di pagare l’ordine." }, { status: 401, headers: noStore });
  }
  const { id } = await params;
  let client: PoolClient | undefined;
  try {
    client = await getDb().connect();
    await client.query("BEGIN");
    const result = await client.query<{
      id: string;
      total: number;
      status: string;
      paymentStatus: string;
      checkoutId: string | null;
      checkoutUrl: string | null;
    }>(
      `SELECT id, total, status, payment_status AS "paymentStatus",
         sumup_checkout_id AS "checkoutId", sumup_checkout_url AS "checkoutUrl"
       FROM orders WHERE id = $1 AND customer_id = $2 FOR UPDATE`,
      [id.toUpperCase(), user.id],
    );
    const order = result.rows[0];
    if (!order) {
      await client.query("ROLLBACK");
      return Response.json({ error: "Ordine non trovato." }, { status: 404, headers: noStore });
    }
    if (order.paymentStatus === "paid") {
      await client.query("COMMIT");
      return Response.json({ paymentStatus: "paid" }, { headers: noStore });
    }
    if (order.status === "cancelled") {
      await client.query("ROLLBACK");
      return Response.json({ error: "Non è possibile pagare un ordine annullato." }, { status: 409, headers: noStore });
    }
    if (order.checkoutId) {
      const current = await getSumUpCheckout(order.checkoutId);
      validateSumUpCheckout(current, {
        id: order.id,
        total: order.total,
        sumup_checkout_id: order.checkoutId,
        sumup_checkout_url: order.checkoutUrl,
      });
      if (current.status === "PAID") {
        await client.query(
          `UPDATE orders
           SET payment_status = 'paid', paid_at = COALESCE(paid_at, NOW()),
               received_payment_method = 'card', online_payment_requested = TRUE,
               status = CASE WHEN status = 'pending' THEN 'confirmed' ELSE status END
           WHERE id = $1`,
          [order.id],
        );
        await client.query("COMMIT");
        return Response.json({ paymentStatus: "paid" }, { headers: noStore });
      }
      if (
        current.status === "PENDING" &&
        order.checkoutUrl &&
        current.checkout_reference.startsWith(`${order.id}-`)
      ) {
        await client.query(
          "UPDATE orders SET online_payment_requested = TRUE WHERE id = $1",
          [order.id],
        );
        await client.query("COMMIT");
        return Response.json({ checkoutUrl: order.checkoutUrl }, { headers: noStore });
      }
    }

    const settings = await getOrderSettings();
    if (!settings.onlinePaymentsEnabled) {
      await client.query("ROLLBACK");
      return Response.json({ error: "I pagamenti online sono momentaneamente disattivati." }, { status: 403, headers: noStore });
    }
    if (!sumUpIsConfigured()) {
      await client.query("ROLLBACK");
      return Response.json({ error: "I pagamenti SumUp non sono ancora configurati." }, { status: 503, headers: noStore });
    }

    const checkout = await createSumUpCheckout(
      { id: order.id, total: order.total },
      new URL(request.url).origin,
    );
    await client.query(
      `UPDATE orders
       SET sumup_checkout_id = $2, sumup_checkout_url = $3,
           online_payment_requested = TRUE
       WHERE id = $1`,
      [order.id, checkout.id, checkout.hosted_checkout_url],
    );
    await client.query("COMMIT");
    return Response.json({ checkoutUrl: checkout.hosted_checkout_url }, { headers: noStore });
  } catch (error) {
    if (client) {
      try {
        await client.query("ROLLBACK");
      } catch (rollbackError) {
        console.error("Failed to roll back SumUp checkout.", rollbackError);
      }
    }
    console.error("Failed to create or retrieve SumUp checkout.", error);
    return Response.json(
      { error: error instanceof SumUpError ? error.message : "Impossibile avviare il pagamento SumUp." },
      { status: error instanceof SumUpError ? 502 : 500, headers: noStore },
    );
  } finally {
    client?.release();
  }
}

export async function GET(_request: Request, { params }: RouteContext) {
  const user = await getOwner();
  if (!user) {
    return Response.json({ error: "Accedi per verificare il pagamento." }, { status: 401, headers: noStore });
  }
  const { id } = await params;
  try {
    const result = await getDb().query<{
      id: string;
      paymentStatus: string;
      checkoutId: string | null;
    }>(
      `SELECT id, payment_status AS "paymentStatus",
         sumup_checkout_id AS "checkoutId"
       FROM orders WHERE id = $1 AND customer_id = $2`,
      [id.toUpperCase(), user.id],
    );
    const order = result.rows[0];
    if (!order) {
      return Response.json({ error: "Ordine non trovato." }, { status: 404, headers: noStore });
    }
    if (order.paymentStatus === "paid" || !order.checkoutId) {
      return Response.json({ paymentStatus: order.paymentStatus }, { headers: noStore });
    }
    const paymentStatus = await confirmSumUpCheckout(order.checkoutId);
    return Response.json({ paymentStatus }, { headers: noStore });
  } catch (error) {
    console.error("Failed to verify SumUp payment.", error);
    return Response.json(
      { error: "Impossibile verificare il pagamento. Riprova tra poco." },
      { status: error instanceof SumUpError ? 502 : 500, headers: noStore },
    );
  }
}
