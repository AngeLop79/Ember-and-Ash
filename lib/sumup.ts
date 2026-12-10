import { randomUUID } from "node:crypto";
import { getDb } from "@/lib/db";

type SumUpCheckoutStatus = "PENDING" | "PAID" | "FAILED" | "EXPIRED";

type SumUpCheckout = {
  id: string;
  status: SumUpCheckoutStatus;
  checkout_reference: string;
  amount: number;
  currency: string;
  merchant_code: string;
  hosted_checkout_url?: string;
};

type OrderPayment = {
  id: string;
  total: number;
  sumup_checkout_id?: string | null;
  sumup_checkout_url?: string | null;
};

export class SumUpError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "SumUpError";
  }
}

export function sumUpIsConfigured(): boolean {
  return Boolean(process.env.SUMUP_API_KEY && process.env.SUMUP_MERCHANT_CODE);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function parseCheckout(value: unknown): SumUpCheckout {
  if (
    !isRecord(value) ||
    typeof value.id !== "string" ||
    !["PENDING", "PAID", "FAILED", "EXPIRED"].includes(String(value.status)) ||
    typeof value.checkout_reference !== "string" ||
    typeof value.amount !== "number" ||
    typeof value.currency !== "string" ||
    typeof value.merchant_code !== "string" ||
    (value.hosted_checkout_url !== undefined &&
      typeof value.hosted_checkout_url !== "string")
  ) {
    throw new SumUpError("SumUp ha restituito una risposta non valida.");
  }
  return value as SumUpCheckout;
}

function isTrustedHostedCheckoutUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return url.protocol === "https:" &&
      (url.hostname === "sumup.com" || url.hostname.endsWith(".sumup.com"));
  } catch {
    return false;
  }
}

async function sumUpRequest(path: string, init?: RequestInit): Promise<SumUpCheckout> {
  const apiKey = process.env.SUMUP_API_KEY;
  if (!apiKey) throw new SumUpError("Il token API SumUp non è configurato.");

  const response = await fetch(`https://api.sumup.com/v0.1${path}`, {
    ...init,
    cache: "no-store",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
    },
  });
  if (!response.ok) {
    throw new SumUpError(`SumUp ha risposto con stato HTTP ${response.status}.`);
  }

  let body: unknown;
  try {
    body = await response.json();
  } catch {
    throw new SumUpError("SumUp ha restituito una risposta non leggibile.");
  }
  return parseCheckout(body);
}

export function validateSumUpCheckout(checkout: SumUpCheckout, order: OrderPayment): void {
  if (
    (order.sumup_checkout_id != null && checkout.id !== order.sumup_checkout_id) ||
    checkout.merchant_code !== process.env.SUMUP_MERCHANT_CODE ||
    checkout.currency !== "EUR" ||
    Math.abs(checkout.amount - order.total / 100) > 0.000001 ||
    !checkout.checkout_reference.startsWith(`${order.id}-`)
  ) {
    throw new SumUpError("I dati del pagamento SumUp non corrispondono all’ordine.");
  }
}

export async function createSumUpCheckout(
  order: OrderPayment,
  origin: string,
): Promise<SumUpCheckout> {
  const merchantCode = process.env.SUMUP_MERCHANT_CODE;
  if (!merchantCode) throw new SumUpError("Il codice esercente SumUp non è configurato.");

  const checkout = await sumUpRequest("/checkouts", {
    method: "POST",
    body: JSON.stringify({
      checkout_reference: `${order.id}-${randomUUID()}`,
      amount: order.total / 100,
      currency: "EUR",
      merchant_code: merchantCode,
      description: `Ordine ${order.id}`,
      return_url: `${origin}/api/payments/sumup`,
      redirect_url: `${origin}/orders/${encodeURIComponent(order.id)}?payment=return`,
      hosted_checkout: { enabled: true },
    }),
  });
  validateSumUpCheckout(checkout, order);
  if (!checkout.hosted_checkout_url || !isTrustedHostedCheckoutUrl(checkout.hosted_checkout_url)) {
    throw new SumUpError("SumUp non ha restituito un collegamento di pagamento sicuro.");
  }
  return checkout;
}

export async function getSumUpCheckout(checkoutId: string): Promise<SumUpCheckout> {
  return sumUpRequest(`/checkouts/${encodeURIComponent(checkoutId)}`);
}

export async function confirmSumUpCheckout(checkoutId: string): Promise<SumUpCheckoutStatus> {
  const result = await getDb().query<OrderPayment>(
    `SELECT id, total, sumup_checkout_id, sumup_checkout_url
     FROM orders WHERE sumup_checkout_id = $1`,
    [checkoutId],
  );
  const order = result.rows[0];
  if (!order || order.sumup_checkout_id !== checkoutId) {
    throw new SumUpError("L’ordine associato al pagamento SumUp non è stato trovato.");
  }

  const checkout = await getSumUpCheckout(checkoutId);
  validateSumUpCheckout(checkout, order);
  if (checkout.status === "PAID") {
    await getDb().query(
      `UPDATE orders
       SET payment_status = 'paid', paid_at = COALESCE(paid_at, NOW()),
           received_payment_method = 'card', online_payment_requested = TRUE,
           status = CASE WHEN status = 'pending' THEN 'confirmed' ELSE status END
       WHERE id = $1`,
      [order.id],
    );
  }
  return checkout.status;
}
