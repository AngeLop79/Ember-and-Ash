import { isAdminApiRequest } from "@/lib/adminApiAuth";
import { getDb } from "@/lib/db";
import { isValidFulfillmentDate } from "@/lib/orderDate";
import { getOrderSettings, type OrderSettings } from "@/lib/orderSettings";
import { sumUpIsConfigured } from "@/lib/sumup";
import type { PoolClient } from "pg";

export const runtime = "nodejs";
const noStore = { "Cache-Control": "no-store" };

function isAuthorized(request: Request) {
  return Boolean(process.env.ADMIN_API_KEY) && isAdminApiRequest(request);
}

export async function GET(request: Request) {
  if (!process.env.ADMIN_API_KEY) {
    return Response.json(
      { error: "La variabile ADMIN_API_KEY non è configurata sul server." },
      { status: 503, headers: noStore },
    );
  }
  if (!isAuthorized(request)) {
    return Response.json({ error: "Accesso non autorizzato." }, { status: 401 });
  }

  try {
    return Response.json(
      { ...(await getOrderSettings()), onlinePaymentsConfigured: sumUpIsConfigured() },
      { headers: noStore },
    );
  } catch (error) {
    console.error("Failed to load order settings.", error);
    return Response.json(
      { error: "Impossibile caricare le impostazioni degli ordini." },
      { status: 503, headers: noStore },
    );
  }
}

export async function PATCH(request: Request) {
  if (!process.env.ADMIN_API_KEY) {
    return Response.json(
      { error: "La variabile ADMIN_API_KEY non è configurata sul server." },
      { status: 503, headers: noStore },
    );
  }
  if (!isAuthorized(request)) {
    return Response.json({ error: "Accesso non autorizzato." }, { status: 401 });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: "Richiesta JSON non valida." }, { status: 400 });
  }

  if (typeof body !== "object" || body === null || Array.isArray(body)) {
    return Response.json({ error: "Impostazioni non valide." }, { status: 400 });
  }

  const settingsBody = body as Record<string, unknown>;
  const hasAcceptingOrders = "acceptingOrders" in settingsBody;
  const hasFulfillmentDate = "fulfillmentDate" in settingsBody;
  const hasOnlinePaymentsEnabled = "onlinePaymentsEnabled" in settingsBody;
  if (
    (!hasAcceptingOrders && !hasFulfillmentDate && !hasOnlinePaymentsEnabled) ||
    (hasAcceptingOrders && typeof settingsBody.acceptingOrders !== "boolean") ||
    (hasOnlinePaymentsEnabled && typeof settingsBody.onlinePaymentsEnabled !== "boolean") ||
    (hasFulfillmentDate && !isValidFulfillmentDate(settingsBody.fulfillmentDate))
  ) {
    return Response.json({ error: "Impostazioni non valide." }, { status: 400 });
  }

  let client: PoolClient | undefined;
  try {
    client = await getDb().connect();
    await client.query("BEGIN");
    const current = await client.query<{
      acceptingOrders: boolean;
      fulfillmentDate: string;
      onlinePaymentsEnabled: boolean;
    }>(
      `SELECT accepting_orders AS "acceptingOrders",
         to_char(fulfillment_date, 'YYYY-MM-DD') AS "fulfillmentDate",
         online_payments_enabled AS "onlinePaymentsEnabled"
       FROM order_settings
       WHERE id = 1
       FOR UPDATE`,
    );
    if (!current.rows[0]) {
      throw new Error("Order settings have not been initialized.");
    }

    const nextSettings = {
      acceptingOrders: hasAcceptingOrders
        ? settingsBody.acceptingOrders as boolean
        : current.rows[0].acceptingOrders,
      fulfillmentDate: hasFulfillmentDate
        ? settingsBody.fulfillmentDate as string
        : current.rows[0].fulfillmentDate,
      onlinePaymentsEnabled: hasOnlinePaymentsEnabled
        ? settingsBody.onlinePaymentsEnabled as boolean
        : current.rows[0].onlinePaymentsEnabled,
    };
    const updated = await client.query<OrderSettings>(
      `UPDATE order_settings
       SET accepting_orders = $1, fulfillment_date = $2,
         online_payments_enabled = $3
       WHERE id = 1
       RETURNING accepting_orders AS "acceptingOrders",
         to_char(fulfillment_date, 'YYYY-MM-DD') AS "fulfillmentDate",
         online_payments_enabled AS "onlinePaymentsEnabled"`,
      [
        nextSettings.acceptingOrders,
        nextSettings.fulfillmentDate,
        nextSettings.onlinePaymentsEnabled,
      ],
    );

    if (nextSettings.fulfillmentDate !== current.rows[0].fulfillmentDate) {
      await client.query(
        "UPDATE orders SET fulfillment_date = $1 WHERE fulfillment_date IS DISTINCT FROM $1::date",
        [nextSettings.fulfillmentDate],
      );
    }

    await client.query("COMMIT");
    return Response.json(
      { ...updated.rows[0], onlinePaymentsConfigured: sumUpIsConfigured() },
      { headers: noStore },
    );
  } catch (error) {
    if (client) {
      try {
        await client.query("ROLLBACK");
      } catch (rollbackError) {
        console.error("Failed to roll back order settings update.", rollbackError);
      }
    }
    console.error("Failed to update order settings.", error);
    return Response.json(
      { error: "Impossibile salvare le impostazioni degli ordini." },
      { status: 500, headers: noStore },
    );
  } finally {
    client?.release();
  }
}
