import { getDb } from "@/lib/db";

export type OrderSettings = {
  acceptingOrders: boolean;
  fulfillmentDate: string;
};

export async function getOrderSettings(): Promise<OrderSettings> {
  const result = await getDb().query<OrderSettings>(
    `SELECT accepting_orders AS "acceptingOrders",
       to_char(fulfillment_date, 'YYYY-MM-DD') AS "fulfillmentDate"
     FROM order_settings
     WHERE id = 1`,
  );
  if (!result.rows[0]) {
    throw new Error("Order settings have not been initialized.");
  }
  return result.rows[0];
}
