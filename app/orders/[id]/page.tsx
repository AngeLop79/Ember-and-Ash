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
  const adminSessionValid = isValidAdminSession(
    (await cookies()).get(ADMIN_SESSION_COOKIE)?.value,
  );
  const user = await getCustomer();
  const customerHasPhone = Boolean(user && normalizeItalianPhone(user.phone));
  if (!adminSessionValid && !customerHasPhone) {
    redirect(`/auth?next=${encodeURIComponent(`/orders/${id}`)}`);
  }
  let order = await getOrderDetails(id);
  if (!order) notFound();
  const customerOwnsOrder = Boolean(customerHasPhone && user && order.customerId === user.id);
  const staff = adminSessionValid && !customerOwnsOrder;
  if (!staff && !customerOwnsOrder) notFound();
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
