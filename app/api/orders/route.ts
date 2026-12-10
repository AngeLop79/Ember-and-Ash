import { createHash, randomBytes } from "node:crypto";
import type { PoolClient } from "pg";
import { MENU_ITEMS } from "@/lib/data";
import { getDb } from "@/lib/db";
import { formatPrice } from "@/lib/utils";
import { CartItem, CustomerInfo } from "@/types";
import { getCustomer } from "@/lib/customerAuth";
import { isSameOrigin } from "@/lib/requestOrigin";
import { sendOrderNotification } from "@/lib/whatsapp";
import { notificationMessage } from "@/lib/orderNotifications";
import { whatsappOrderNotificationsEnabled } from "@/lib/features";
import { normalizeItalianPhone } from "@/lib/phone";
import {
  isEnabledOrderType,
  isEnabledPaymentMethod,
  type OrderType,
  type PaymentMethod,
} from "@/lib/orderConfig";
import { isPickupTime } from "@/lib/pickupTimes";
import { getOrderSettings } from "@/lib/orderSettings";
import { formatFulfillmentDate } from "@/lib/orderDate";
import { sumUpIsConfigured } from "@/lib/sumup";

export const runtime = "nodejs";

type OrderRequest = {
  items: { id: string; quantity: number; notes?: string; accessoryIds: string[] }[];
  customer: CustomerInfo;
  type: OrderType;
  pickupTime: string | null;
  paymentMethod: PaymentMethod;
  payOnline: boolean;
  whatsappConsent: boolean;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function parseOrderRequest(value: unknown): OrderRequest | null {
  if (!isRecord(value) || !isRecord(value.customer)) return null;
  const { items, customer, type, paymentMethod } = value;
  const payOnline = value.payOnline === true;

  if (
    !Array.isArray(items) ||
    items.length === 0 ||
    items.length > 30 ||
    !isEnabledOrderType(type) ||
    (value.payOnline !== undefined && typeof value.payOnline !== "boolean") ||
    (payOnline
      ? paymentMethod !== "card"
      : paymentMethod === "card" ||
        (paymentMethod !== "cash" && !isEnabledPaymentMethod(paymentMethod))) ||
    (value.whatsappConsent !== undefined && typeof value.whatsappConsent !== "boolean")
  ) {
    return null;
  }

  let pickupTime: string | null = null;
  if (type === "pickup") {
    if (!isPickupTime(value.pickupTime)) return null;
    pickupTime = value.pickupTime;
  } else if (value.pickupTime !== undefined && value.pickupTime !== null) {
    return null;
  }

  const normalizedItems: OrderRequest["items"] = [];
  for (const item of items) {
    if (
      !isRecord(item) ||
      typeof item.id !== "string" ||
      !Number.isInteger(item.quantity) ||
      (item.quantity as number) < 1 ||
      (item.quantity as number) > 100 ||
      (item.notes !== undefined &&
        (typeof item.notes !== "string" || item.notes.length > 500)) ||
      (item.accessoryIds !== undefined &&
        (!Array.isArray(item.accessoryIds) ||
          item.accessoryIds.length > 20 ||
          !item.accessoryIds.every((id) => typeof id === "string" && id.length <= 100) ||
          new Set(item.accessoryIds).size !== item.accessoryIds.length))
    ) {
      return null;
    }
    normalizedItems.push({
      id: item.id,
      quantity: item.quantity as number,
      notes: item.notes as string | undefined,
      accessoryIds: (item.accessoryIds as string[] | undefined) ?? [],
    });
  }

  const customerName =
    typeof customer.name === "string" ? customer.name.trim() : "";
  const phone = typeof customer.phone === "string" ? customer.phone.trim() : "";
  const email =
    typeof customer.email === "string" ? customer.email.trim() : "";
  const address =
    typeof customer.address === "string" ? customer.address.trim() : "";
  const normalizedPhone = normalizeItalianPhone(phone);

  if (
    customerName.length < 2 ||
    customerName.length > 120 ||
    !normalizedPhone ||
    phone.length > 40 ||
    email.length > 254 ||
    address.length > 500 ||
    (email.length > 0 && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))
  ) {
    return null;
  }

  return {
    items: normalizedItems,
    customer: { name: customerName, phone: normalizedPhone, email, address },
    type,
    pickupTime,
    paymentMethod: payOnline ? "card" : paymentMethod as PaymentMethod,
    payOnline,
    whatsappConsent: value.whatsappConsent === true,
  };
}

export async function POST(request: Request) {
  if (!isSameOrigin(request)) {
    return Response.json({ error: "Origine non valida." }, { status: 403 });
  }
  try {
    if (!(await getOrderSettings()).acceptingOrders) {
      return Response.json(
        { error: "Gli ordini sono temporaneamente sospesi." },
        { status: 403 },
      );
    }
  } catch (error) {
    console.error("Failed to verify order availability.", error);
    return Response.json(
      { error: "Impossibile verificare la disponibilità degli ordini." },
      { status: 503 },
    );
  }
  let user;
  try {
    user = await getCustomer();
  } catch (error) {
    console.error("Failed to verify order customer.", error);
    return Response.json({ error: "Impossibile verificare l'accesso. Riprova." }, { status: 503 });
  }
  if (!user) {
    return Response.json({ error: "Accedi prima di completare l'ordine." }, { status: 401 });
  }
  if (!normalizeItalianPhone(user.phone)) {
    return Response.json({ error: "Completa il profilo inserendo il tuo telefono prima di ordinare." }, { status: 403 });
  }
  const requestKey = request.headers.get("Idempotency-Key");
  if (!requestKey || !/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i.test(requestKey)) {
    return Response.json({ error: "Identificativo della richiesta non valido." }, { status: 400 });
  }
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return Response.json(
      { error: "Il formato della richiesta JSON non è valido." },
      { status: 400 },
    );
  }

  const order = parseOrderRequest(body);
  if (!order) {
    return Response.json(
      { error: "I dettagli dell’ordine non sono validi." },
      { status: 400 },
    );
  }
  if (order.payOnline && !sumUpIsConfigured()) {
    return Response.json(
      { error: "I pagamenti SumUp non sono ancora configurati." },
      { status: 503 },
    );
  }

  const menuById = new Map(MENU_ITEMS.map((item) => [item.id, item]));
  const pricedItems: (CartItem & { quantity: number })[] = [];
  const requestedAccessoryIds = [...new Set(order.items.flatMap((item) => item.accessoryIds))];
  let accessoriesByProduct = new Map<string, { id: string; name: string; description: string }>();

  if (requestedAccessoryIds.length > 0) {
    try {
      const feature = await getDb().query<{ enabled: boolean }>(
        "SELECT enabled FROM accessory_settings WHERE id = 1",
      );
      if (!feature.rows[0]?.enabled) {
        return Response.json({ error: "Le personalizzazioni non sono attualmente disponibili." }, { status: 400 });
      }
      const availableAccessories = await getDb().query<{
        menuItemId: string; id: string; name: string; description: string;
      }>(
        `SELECT ap.menu_item_id AS "menuItemId", a.id, a.name, a.description
         FROM accessory_products ap
         JOIN accessories a ON a.id = ap.accessory_id AND a.available = TRUE
         JOIN accessory_product_settings ps
           ON ps.menu_item_id = ap.menu_item_id AND ps.enabled = TRUE
         WHERE a.id = ANY($1::text[])`,
        [requestedAccessoryIds],
      );
      accessoriesByProduct = new Map(availableAccessories.rows.map((accessory) => [
        `${accessory.menuItemId}:${accessory.id}`,
        { id: accessory.id, name: accessory.name, description: accessory.description },
      ]));
    } catch (error) {
      console.error("Failed to validate order accessories.", error);
      return Response.json({ error: "Impossibile verificare le personalizzazioni." }, { status: 503 });
    }
  }

  for (const requestedItem of order.items) {
    const menuItem = menuById.get(requestedItem.id);
    if (!menuItem || !menuItem.available) {
      return Response.json(
        { error: "Uno o più piatti selezionati non sono disponibili." },
        { status: 400 },
      );
    }
    const accessories = requestedItem.accessoryIds.map((accessoryId) =>
      accessoriesByProduct.get(`${menuItem.id}:${accessoryId}`),
    );
    if (accessories.some((accessory) => !accessory)) {
      return Response.json({ error: "Una personalizzazione selezionata non è più disponibile per questo prodotto." }, { status: 400 });
    }
    pricedItems.push({
      ...menuItem,
      quantity: requestedItem.quantity,
      notes: requestedItem.notes,
      accessories: accessories as NonNullable<CartItem["accessories"]>,
    });
  }

  const subtotal = pricedItems.reduce(
    (sum, item) => sum + item.price * item.quantity,
    0,
  );
  const deliveryFee = 0;
  const total = subtotal + deliveryFee;
  const notify =
    whatsappOrderNotificationsEnabled() &&
    order.whatsappConsent &&
    !order.payOnline;
  let id = `EA-${randomBytes(8).toString("hex").toUpperCase()}`;
  const requestHash = createHash("sha256").update(JSON.stringify(order)).digest("hex");
  let saved = {
    id,
    publicCode: "",
    total,
    subtotal,
    deliveryFee,
    status: "pending",
    fulfillmentDate: "",
  };
  let existing = false;
  let client: PoolClient | undefined;

  try {
    client = await getDb().connect();
    await client.query("BEGIN");
    const settingsResult = await client.query<{
      acceptingOrders: boolean;
      fulfillmentDate: string;
      onlinePaymentsEnabled: boolean;
    }>(
      `SELECT accepting_orders AS "acceptingOrders",
         to_char(fulfillment_date, 'YYYY-MM-DD') AS "fulfillmentDate",
         online_payments_enabled AS "onlinePaymentsEnabled"
       FROM order_settings WHERE id = 1 FOR SHARE`,
    );
    const orderSettings = settingsResult.rows[0];
    if (!orderSettings) {
      throw new Error("Order settings have not been initialized.");
    }
    await client.query("SELECT pg_advisory_xact_lock(hashtextextended($1, 0))", [`${user.id}:${requestKey}`]);
    const previous = await client.query<{
      id: string; publicCode: string; total: number; subtotal: number; deliveryFee: number; status: string; request_hash: string; fulfillmentDate: string;
    }>(
      `SELECT id, public_code AS "publicCode", total, subtotal,
         delivery_fee AS "deliveryFee", status, request_hash,
         to_char(fulfillment_date, 'YYYY-MM-DD') AS "fulfillmentDate"
       FROM orders WHERE customer_id = $1 AND request_key = $2`, [user.id, requestKey],
    );
    if (previous.rows[0]) {
      if (previous.rows[0].request_hash !== requestHash) {
        await client.query("ROLLBACK");
        return Response.json({ error: "Questa richiesta e' gia' stata usata per un ordine diverso." }, { status: 409 });
      }
      const previousOrder = previous.rows[0];
      saved = {
        id: previousOrder.id,
        publicCode: previousOrder.publicCode,
        total: previousOrder.total,
        subtotal: previousOrder.subtotal,
        deliveryFee: previousOrder.deliveryFee,
        status: previousOrder.status,
        fulfillmentDate: previousOrder.fulfillmentDate,
      };
      id = saved.id;
      existing = true;
    } else {
      if (!orderSettings.acceptingOrders) {
        await client.query("ROLLBACK");
        return Response.json(
          { error: "Gli ordini sono temporaneamente sospesi." },
          { status: 403 },
        );
      }
      if (order.payOnline && !orderSettings.onlinePaymentsEnabled) {
        await client.query("ROLLBACK");
        return Response.json(
          { error: "I pagamenti online sono momentaneamente disattivati." },
          { status: 403 },
        );
      }
      if (
        !order.payOnline &&
        !isEnabledPaymentMethod(order.paymentMethod) &&
        !(orderSettings.onlinePaymentsEnabled && order.paymentMethod === "cash")
      ) {
        await client.query("ROLLBACK");
        return Response.json(
          { error: "Il metodo di pagamento selezionato non è disponibile." },
          { status: 400 },
        );
      }

      const inserted = await client.query<{
        publicCode: string;
        fulfillmentDate: string;
      }>(
        `INSERT INTO orders (
          id, customer_name, customer_phone, customer_email, customer_address,
          order_type, pickup_time, fulfillment_date, subtotal, delivery_fee, total,
          payment_method, customer_id, request_key, request_hash, whatsapp_consent_at,
          online_payment_requested
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17)
        RETURNING public_code AS "publicCode",
          to_char(fulfillment_date, 'YYYY-MM-DD') AS "fulfillmentDate"`,
        [
          id,
          order.customer.name,
          order.customer.phone,
          order.customer.email || null,
          order.customer.address || null,
          order.type,
          order.pickupTime,
          orderSettings.fulfillmentDate,
          subtotal,
          deliveryFee,
          total,
          order.paymentMethod,
          user.id,
          requestKey,
          requestHash,
          notify ? new Date() : null,
          order.payOnline,
        ],
      );
      saved.publicCode = inserted.rows[0].publicCode;
      saved.fulfillmentDate = inserted.rows[0].fulfillmentDate;

      for (const item of pricedItems) {
        await client.query(
          `INSERT INTO order_items (
            order_id, menu_item_id, name, unit_price, quantity, notes, accessories
          ) VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb)`,
          [id, item.id, item.name, item.price, item.quantity, item.notes || null, JSON.stringify(item.accessories ?? [])],
        );
      }

      if (notify) {
        const orderTypeLabel =
          order.type === "pickup"
            ? `Ritiro il ${formatFulfillmentDate(orderSettings.fulfillmentDate)} · Orario di ritiro: ${order.pickupTime}`
            : `Consumo al ristorante il ${formatFulfillmentDate(orderSettings.fulfillmentDate)}`;
        const parameters = [
          order.customer.name,
          id,
          pricedItems.map((item) =>
            `${item.quantity} x ${item.name} (${formatPrice(item.price * item.quantity)})${item.accessories?.length ? ` [${item.accessories.map(({ name }) => name).join(", ")}]` : ""}${item.notes ? ` - ${item.notes}` : ""}`,
          ).join("; "),
          formatPrice(total),
          orderTypeLabel,
          order.customer.address || "Non previsto",
          "Ricevuto, in attesa di conferma",
        ].map((text) => text.replace(/\s+/g, " ").trim());
        await client.query(
          `INSERT INTO order_notifications (order_id, recipient, parameters)
           VALUES ($1, $2, $3)`,
          [id, order.customer.phone.replace(/^\+/, ""), JSON.stringify(parameters)],
        );
      }
    }
    await client.query("COMMIT");
  } catch (error) {
    if (client) {
      try {
        await client.query("ROLLBACK");
      } catch (rollbackError) {
        console.error("Failed to roll back order transaction.", rollbackError);
      }
    }
    console.error("Failed to save order to PostgreSQL.", error);
    return Response.json(
      { error: "Non è stato possibile salvare l’ordine. Riprova." },
      { status: 500 },
    );
  } finally {
    client?.release();
  }

  let notification: string | undefined;
  try {
    if (whatsappOrderNotificationsEnabled()) {
      notification = notify
        ? notificationMessage(await sendOrderNotification(id))
        : notificationMessage(null);
    }
  } catch (error) {
    console.error("Order saved but WhatsApp outcome could not be recorded.", { orderId: id, error });
    notification = "Ordine salvato. Esito WhatsApp non disponibile: non ripetere l'ordine.";
  }
  return Response.json({ ...saved, notification }, {
    status: existing ? 200 : 201,
    headers: { "Cache-Control": "no-store" },
  });
}
