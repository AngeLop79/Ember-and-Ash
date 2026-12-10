"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { formatPrice } from "@/lib/utils";
import { formatFulfillmentDate } from "@/lib/orderDate";
import { ORDER_TYPES, PAYMENT_METHODS, orderStatusLabel } from "@/lib/orderDisplay";
import type { OrderDetails as Order } from "@/lib/orders";
import RefreshOrder from "@/components/order/RefreshOrder";
import { useFeatureStore } from "@/store/featureStore";

export default function OrderDetails({
  order,
  staff = false,
}: {
  order: Order;
  staff?: boolean;
}) {
  const router = useRouter();
  const onlinePaymentsAvailable = useFeatureStore((state) => state.onlinePaymentsAvailable);
  const [paymentMessage, setPaymentMessage] = useState("");
  const [checkingPayment, setCheckingPayment] = useState(false);

  const checkPayment = async () => {
    try {
      const response = await fetch(`/api/orders/${encodeURIComponent(order.id)}/payment`, {
        cache: "no-store",
      });
      setCheckingPayment(true);
      const result: unknown = await response.json();
      if (!response.ok || typeof result !== "object" || result === null) {
        throw new Error(
          typeof result === "object" && result !== null && "error" in result &&
          typeof result.error === "string"
            ? result.error
            : "Non è stato possibile verificare il pagamento.",
        );
      }
      if ("paymentStatus" in result && result.paymentStatus === "paid") {
        setPaymentMessage("Pagamento SumUp confermato.");
        router.refresh();
      } else {
        setPaymentMessage("Pagamento non ancora confermato. Aggiorna tra poco.");
      }
    } catch (error) {
      setPaymentMessage(
        error instanceof Error ? error.message : "Non è stato possibile verificare il pagamento.",
      );
    } finally {
      setCheckingPayment(false);
    }
  };

  const startPayment = async () => {
    setCheckingPayment(true);
    try {
      const response = await fetch(`/api/orders/${encodeURIComponent(order.id)}/payment`, {
        method: "POST",
      });
      const result: unknown = await response.json();
      if (!response.ok || typeof result !== "object" || result === null) {
        throw new Error(
          typeof result === "object" && result !== null && "error" in result &&
          typeof result.error === "string"
            ? result.error
            : "Non è stato possibile avviare il pagamento.",
        );
      }
      if ("paymentStatus" in result && result.paymentStatus === "paid") {
        router.refresh();
        return;
      }
      if (!("checkoutUrl" in result) || typeof result.checkoutUrl !== "string") {
        throw new Error("SumUp non ha restituito il collegamento di pagamento.");
      }
      const checkoutUrl = new URL(result.checkoutUrl);
      if (checkoutUrl.protocol !== "https:" || !checkoutUrl.hostname.endsWith(".sumup.com")) {
        throw new Error("Il collegamento di pagamento SumUp non è valido.");
      }
      window.location.assign(checkoutUrl.href);
    } catch (error) {
      setPaymentMessage(
        error instanceof Error ? error.message : "Non è stato possibile avviare il pagamento.",
      );
    } finally {
      setCheckingPayment(false);
    }
  };
  const canPayOnline =
    (onlinePaymentsAvailable || order.onlinePayment) &&
    order.paymentStatus !== "paid" &&
    order.status !== "cancelled" &&
    !staff;

  return (
    <article className="card" style={{ padding: "clamp(18px, 4vw, 32px)", overflowWrap: "anywhere" }}>
      <p className="section-label">Numero ordine da mostrare in cassa</p>
      <h1 className="font-display" style={{ fontSize: "clamp(40px, 10vw, 72px)", color: "#D4A843", margin: "12px 0" }}>{order.publicCode}</h1>
      <p style={{ fontSize: "20px", marginBottom: "12px" }}>{order.customer}</p>
      <p style={{ color: "#D4A843", marginBottom: "12px" }}>{orderStatusLabel(order.status, order.type)}</p>
      <p style={{ marginBottom: "12px" }}>{ORDER_TYPES[order.type]} · {order.createdAt.toLocaleString("it-IT", { timeZone: "Europe/Rome" })}</p>
      <p style={{ color: "#D4A843", marginBottom: "12px" }}>
        {order.pickupTime ? "Data di ritiro" : "Data di evasione"}:{" "}
        {formatFulfillmentDate(order.fulfillmentDate)}
      </p>
      {order.pickupTime && <p style={{ color: "#D4A843", fontWeight: 700, marginBottom: "16px" }}>Orario di ritiro: {order.pickupTime}</p>}
      <div style={{ display: "grid", gap: "12px", marginBottom: "24px" }}>
        {order.items.map((item, index) => (
          <div key={index} style={{ borderBottom: "1px solid #3D3028", paddingBottom: "10px" }}>
            <p>{item.quantity} x {item.name} — {formatPrice(item.quantity * item.unitPrice)}</p>
            {!!item.accessories?.length && (
              <p style={{ color: "#D4A843", fontSize: "13px", marginTop: "4px" }}>
                Accessori: {item.accessories.map(({ name }) => name).join(", ")} · gratuiti
              </p>
            )}
            {item.notes && <p style={{ color: "#8A7566", fontSize: "13px" }}>Note: {item.notes}</p>}
          </div>
        ))}
      </div>
      <p>Piatti: {formatPrice(order.subtotal)}</p>
      <p style={{ fontSize: "28px", fontWeight: 700, margin: "16px 0" }}>Totale {formatPrice(order.total)}</p>
      <p style={{ color: order.paymentStatus === "paid" ? "#6EE7B7" : "#D4A843", fontWeight: 700 }}>
        {order.paymentStatus === "paid"
          ? "PAGATO"
          : order.status === "cancelled"
            ? "ORDINE ANNULLATO"
            : order.onlinePayment
              ? "PAGAMENTO ONLINE IN ATTESA"
              : onlinePaymentsAvailable
                ? "DA PAGARE · ONLINE O IN CASSA"
                : "DA PAGARE IN CASSA"}
      </p>
      {canPayOnline && (
        <div style={{ marginTop: "12px" }}>
          <button
            type="button"
            className="btn-ember"
            disabled={checkingPayment}
            onClick={() => void startPayment()}
          >
            {checkingPayment ? "Verifica in corso..." : "Completa pagamento online"}
          </button>
          {order.onlinePayment && (
            <button
              type="button"
              className="btn-ghost"
              disabled={checkingPayment}
              onClick={() => void checkPayment()}
              style={{ marginLeft: "8px" }}
            >
              Aggiorna esito
            </button>
          )}
          {paymentMessage && <p role="status" style={{ marginTop: "10px" }}>{paymentMessage}</p>}
        </div>
      )}
      {order.receivedPaymentMethod && <p>{PAYMENT_METHODS[order.receivedPaymentMethod]}</p>}
      {order.paidAt && <p>Pagamento registrato: {order.paidAt.toLocaleString("it-IT", { timeZone: "Europe/Rome" })}</p>}
      {order.collectedAt && <p>Ritiro registrato: {order.collectedAt.toLocaleString("it-IT", { timeZone: "Europe/Rome" })}</p>}
      <p style={{ color: "#8A7566", fontSize: "13px", margin: "20px 0" }}>
        Mostra il numero allo staff. Questo riepilogo non e&apos; un documento fiscale.
        Lo staff verifica pagamento e ritiro sul sistema.
      </p>
      <p style={{
        color: "#F5EDD8",
        background: "rgba(212,168,67,0.12)",
        border: "1px solid rgba(212,168,67,0.28)",
        borderRadius: "10px",
        padding: "12px 14px",
        marginBottom: "18px",
        fontWeight: 700,
      }}>
        Ammazzasti u porcu e ti chiudisti e de l&apos;amici toi ti ne scordasti!
      </p>
      <Link href={staff ? "/admin/cash" : "/tracking"} style={{ color: "#D4A843" }}>
        {staff ? "Torna alla cassa" : "Tutti i miei ordini"}
      </Link>
      <div style={{ marginTop: "16px" }}><RefreshOrder /></div>
    </article>
  );
}
