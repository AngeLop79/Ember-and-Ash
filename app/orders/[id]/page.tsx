import { cookies } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { getCustomer } from "@/lib/customerAuth";
import { ADMIN_SESSION_COOKIE, isValidAdminSession } from "@/lib/adminSession";
import { getOrderDetails } from "@/lib/orders";
import OrderDetails from "@/components/order/OrderDetails";
import { normalizeItalianPhone } from "@/lib/phone";
import { confirmSumUpCheckout } from "@/lib/sumup";

export default async function OrderPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ payment?: string }>;
}) {
  const { id } = await params;
  const query = await searchParams;
  const staff = isValidAdminSession((await cookies()).get(ADMIN_SESSION_COOKIE)?.value);
  const user = staff ? null : await getCustomer();
  if (!staff && (!user || !normalizeItalianPhone(user.phone))) {
    redirect(`/auth?next=${encodeURIComponent(`/orders/${id}`)}`);
  }
  let order = await getOrderDetails(id);
  if (!order || (!staff && order.customerId !== user?.id)) notFound();
  if (
    query.payment === "return" &&
    order.onlinePayment &&
    order.sumupCheckoutId &&
    order.paymentStatus !== "paid"
  ) {
    try {
      await confirmSumUpCheckout(order.sumupCheckoutId);
      order = (await getOrderDetails(id)) ?? order;
    } catch (error) {
      console.error("Failed to verify SumUp payment after redirect.", error);
    }
  }

  return (
    <section style={{ maxWidth: "760px", margin: "0 auto", padding: "96px 16px 40px" }}>
      <OrderDetails order={order} staff={staff} />
    </section>
  );
}
