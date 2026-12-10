import { getDb } from "@/lib/db";

export type OrderSettings = {
  acceptingOrders: boolean;
  fulfillmentDate: string;
  onlinePaymentsEnabled: boolean;
};

export async function getOrderSettings(): Promise<OrderSettings> {
  const result = await getDb().query<OrderSettings>(
    `SELECT accepting_orders AS "acceptingOrders",
       to_char(fulfillment_date, 'YYYY-MM-DD') AS "fulfillmentDate",
       online_payments_enabled AS "onlinePaymentsEnabled"
     FROM order_settings
     WHERE id = 1`,
  );
  if (!result.rows[0]) {
    throw new Error("Order settings have not been initialized.");
  }
  return result.rows[0];
}
