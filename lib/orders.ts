import { getDb } from "@/lib/db";
import type { OrderStatus } from "@/types";

export type OrderDetails = {
  id: string;
  publicCode: string;
  customerId: string | null;
  customer: string;
  phone: string | null;
  status: OrderStatus;
  type: "delivery" | "pickup" | "dine-in";
  pickupTime: string | null;
  fulfillmentDate: string;
  total: number;
  subtotal: number;
  deliveryFee: number;
  paymentStatus: "pending" | "paid" | "failed";
  paymentMethod: "card" | "cash" | "transfer";
  onlinePayment: boolean;
  sumupCheckoutId: string | null;
  paidAt: Date | null;
  collectedAt: Date | null;
  receivedPaymentMethod: "cash" | "card" | "transfer" | null;
  createdAt: Date;
  address: string | null;
  items: {
    name: string;
    quantity: number;
    unitPrice: number;
    notes: string | null;
    accessories: { id: string; name: string; description: string }[];
  }[];
};

const ORDER_DETAILS_QUERY = `SELECT o.id, o.public_code AS "publicCode", o.customer_id AS "customerId",
      o.customer_name AS customer, o.customer_phone AS phone, o.status, o.order_type AS type, o.total, o.subtotal,
      o.payment_method AS "paymentMethod", o.pickup_time AS "pickupTime",
      to_char(o.fulfillment_date, 'YYYY-MM-DD') AS "fulfillmentDate",
      o.delivery_fee AS "deliveryFee", o.payment_status AS "paymentStatus",
      o.online_payment_requested AS "onlinePayment",
      o.sumup_checkout_id AS "sumupCheckoutId",
      o.paid_at AS "paidAt", o.collected_at AS "collectedAt",
      o.received_payment_method AS "receivedPaymentMethod",
      o.created_at AS "createdAt", o.customer_address AS address,
      COALESCE(json_agg(json_build_object(
        'name', i.name, 'quantity', i.quantity, 'unitPrice', i.unit_price, 'notes', i.notes,
        'accessories', i.accessories
      ) ORDER BY i.id) FILTER (WHERE i.id IS NOT NULL), '[]') AS items
     FROM orders o LEFT JOIN order_items i ON i.order_id = o.id`;

export async function getOrderDetails(id: string): Promise<OrderDetails | null> {
  const result = await getDb().query<OrderDetails>(
    `${ORDER_DETAILS_QUERY}
     WHERE o.id = $1 GROUP BY o.id`,
    [id.toUpperCase()],
  );
  return result.rows[0] ?? null;
}

export async function getAllOrderDetails(): Promise<OrderDetails[]> {
  const result = await getDb().query<OrderDetails>(
    `${ORDER_DETAILS_QUERY}
     GROUP BY o.id
     ORDER BY o.fulfillment_date ASC, o.pickup_time ASC NULLS LAST,
       o.created_at ASC, o.id ASC`,
  );
  return result.rows;
}
