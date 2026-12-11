import { cookies } from "next/headers";
import Link from "next/link";
import { redirect } from "next/navigation";
import PrintOrdersButton from "@/components/admin/PrintOrdersButton";
import { ADMIN_SESSION_COOKIE, isValidAdminSession } from "@/lib/adminSession";
import { ORDER_TYPES, PAYMENT_METHODS, orderStatusLabel } from "@/lib/orderDisplay";
import { formatFulfillmentDate } from "@/lib/orderDate";
import { getAllOrderDetails } from "@/lib/orders";
import { formatPrice } from "@/lib/utils";
import styles from "./page.module.css";

const ITALIAN_DATE_TIME = new Intl.DateTimeFormat("it-IT", {
  dateStyle: "short",
  timeStyle: "short",
  timeZone: "Europe/Rome",
});

export default async function PrintOrdersPage() {
  const session = (await cookies()).get(ADMIN_SESSION_COOKIE)?.value;
  if (!isValidAdminSession(session)) redirect("/admin/login");

  const orders = await getAllOrderDetails();
  const generatedAt = ITALIAN_DATE_TIME.format(new Date());

  return (
    <main id="print-summary" className={styles.page}>
      <header className={styles.header}>
        <div>
          <p className={styles.eyebrow}>XIII Sagra del Maiale</p>
          <h1>Riepilogo completo ordini</h1>
          <p className={styles.generated}>
            Generato il {generatedAt} · {orders.length} ordini · Dal più vecchio al più recente
          </p>
          <p className={styles.note}>
            Sono inclusi anche gli ordini annullati, segnalati nel dettaglio.
          </p>
        </div>
        <div className={`${styles.actions} print-summary-actions`}>
          <PrintOrdersButton />
          <Link href="/admin" className={styles.backLink}>Torna all&apos;amministrazione</Link>
        </div>
      </header>

      {orders.length === 0 ? (
        <p className={styles.empty}>Non ci sono ordini da stampare.</p>
      ) : (
        <div className={styles.orders}>
          {orders.map((order, index) => {
            const paymentMethod = order.receivedPaymentMethod ?? order.paymentMethod;
            const isPaid = order.paymentStatus === "paid";

            return (
              <article className={styles.order} key={order.id}>
                <header className={styles.orderHeader}>
                  <span className={styles.sequence}>{String(index + 1).padStart(3, "0")}</span>
                  <div className={styles.identity}>
                    <h2>Ordine #{order.publicCode}</h2>
                    <p>
                      Prenotato: {ITALIAN_DATE_TIME.format(order.createdAt)} ·{" "}
                      {ORDER_TYPES[order.type]}
                    </p>
                  </div>
                  <div className={styles.orderBadges}>
                    <span className={`${styles.payment} ${isPaid ? styles.paid : styles.unpaid}`}>
                      {isPaid ? "PAGATO" : "NON PAGATO"}
                    </span>
                    {order.type === "pickup" && (
                      <span className={styles.pickupTime}>
                        <span className={styles.pickupLabel}>ORARIO DI RITIRO</span>
                        <strong className={styles.pickupValue}>
                          {order.pickupTime || "NON INDICATO"}
                        </strong>
                      </span>
                    )}
                  </div>
                </header>

                <div className={styles.details}>
                  <section className={styles.customer}>
                    <h3>Cliente</h3>
                    <p className={styles.customerName}>{order.customer}</p>
                    <p>Telefono: {order.phone || "Non disponibile"}</p>
                    <p>Stato ordine: {orderStatusLabel(order.status, order.type)}</p>
                    <p>Data di evasione: {formatFulfillmentDate(order.fulfillmentDate)}</p>
                    <p>
                      {order.receivedPaymentMethod ? "Incassato tramite" : "Metodo indicato"}:{" "}
                      {PAYMENT_METHODS[paymentMethod]}
                    </p>
                  </section>

                  <section className={styles.itemsSection}>
                    <h3>Prodotti</h3>
                    <ul className={styles.items}>
                      {order.items.map((item, itemIndex) => (
                        <li key={`${item.name}-${itemIndex}`}>
                          <div className={styles.itemRow}>
                            <span><strong>{item.quantity} × {item.name}</strong></span>
                            <span>
                              {formatPrice(item.unitPrice)} cad. · {formatPrice(item.unitPrice * item.quantity)}
                            </span>
                          </div>
                          {item.accessories.length > 0 && (
                            <p className={styles.itemNote}>
                              Personalizzazioni: {item.accessories.map(({ name }) => name).join(", ")}
                            </p>
                          )}
                          {item.notes && <p className={styles.itemNote}>Note: {item.notes}</p>}
                        </li>
                      ))}
                    </ul>
                  </section>
                </div>

                <footer className={styles.orderFooter}>
                  <span>
                    {order.status === "cancelled" ? "ORDINE ANNULLATO" : orderStatusLabel(order.status, order.type)}
                  </span>
                  <strong>Totale: {formatPrice(order.total)}</strong>
                </footer>
              </article>
            );
          })}
        </div>
      )}
    </main>
  );
}
