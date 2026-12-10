import { CartItem } from "@/types";
import { RESTAURANT_INFO } from "./data";
import { formatFulfillmentDate } from "./orderDate";

export function formatPrice(amount: number): string {
  // Keep server and browser formatting identical during hydration.
  const cents = Math.round(amount);
  const absoluteCents = Math.abs(cents);
  const euros = Math.floor(absoluteCents / 100)
    .toString()
    .replace(/\B(?=(\d{3})+(?!\d))/g, ".");
  const centPart = (absoluteCents % 100).toString().padStart(2, "0");
  const sign = cents < 0 ? "-" : "";

  return `${sign}${euros},${centPart}\u00a0€`;
}

export function generateOrderId(): string {
  return `EA-${Date.now().toString(36).toUpperCase()}-${Math.random()
    .toString(36)
    .slice(2, 6)
    .toUpperCase()}`;
}

export function buildWhatsAppOrderMessage(
  items: CartItem[],
  total: number,
  type: "pickup" | "dine-in",
  customerName: string | undefined,
  pickupTime: string | null,
  fulfillmentDate?: string,
): string {
  if (type === "pickup" && !pickupTime) {
    throw new Error("È necessario selezionare un orario di ritiro.");
  }

  const itemLines = items
    .map(
      (item) =>
        `- ${item.name} x${item.quantity} - ${formatPrice(item.price * item.quantity)}${
          item.notes ? ` _(${item.notes})_` : ""
        }${item.accessories?.length ? `\n  Personalizzazioni gratuite: ${item.accessories.map(({ name }) => name).join(", ")}` : ""}`,
    )
    .join("\n");

  const orderType =
    type === "pickup"
      ? `*Orario di ritiro: ${pickupTime}*`
      : "*Consumo al ristorante*";
  const fulfillment =
    fulfillmentDate ? `*Data di evasione: ${formatFulfillmentDate(fulfillmentDate)}*` : "";

  return encodeURIComponent(
    `Salve I ragazzi del sole!\n\nVorrei effettuare un ordine:\n\n${itemLines}\n\n*Totale: ${formatPrice(
      total,
    )}*${fulfillment ? `\n\n${fulfillment}` : ""}\n\n${orderType}${
      customerName ? `\n\nNome: ${customerName}` : ""
    }\n\nConfermate il mio ordine, grazie!`,
  );
}

export function buildWhatsAppReservationMessage(
  name: string,
  date: string,
  time: string,
  guests: number,
  requests?: string,
): string {
  return encodeURIComponent(
    `Salve I ragazzi del sole!\n\nVorrei prenotare un tavolo:\n\nNome: ${name}\nData: ${date}\nOra: ${time}\nOspiti: ${guests}${
      requests ? `\nRichieste speciali: ${requests}` : ""
    }\n\nConfermate la mia prenotazione, grazie!`,
  );
}

export function buildAdminOrderReminderMessage(
  order: {
    customerName: string;
    orderNumber: string;
    total: number;
    paymentStatus: string;
  },
  orderUrl: string,
  onlinePaymentsAvailable: boolean,
): string {
  const customerName = order.customerName.replace(/\s+/g, " ").trim();
  const message = order.paymentStatus === "paid"
    ? `Ciao *${customerName}*, ecco il promemoria del tuo ordine *#${order.orderNumber}* (Pagato) per la Sagra del Maiale.\n\nQui trovi il riepilogo e il codice per saltare la fila: ${orderUrl}\n\nTi aspettiamo!`
    : `Ciao *${customerName}*, ecco il promemoria del tuo ordine *#${order.orderNumber}* (${formatPrice(order.total)}) per la Sagra del Maiale.\n\n${
      onlinePaymentsAvailable
        ? `Qui puoi controllare l’ordine ed eventualmente pagarlo online con carta per saltare la fila alla cassa: ${orderUrl}`
        : `Qui puoi controllare il riepilogo del tuo ordine: ${orderUrl}`
    }\n\nTi aspettiamo!`;

  return encodeURIComponent(message);
}

export function getWhatsAppUrl(message: string): string {
  return `https://wa.me/${RESTAURANT_INFO.whatsapp.replace(/\+/g, "")}?text=${message}`;
}

export function getSpiceLevelLabel(level: number): string {
  const labels = ["Delicato", "Medio", "Piccante", "Molto piccante 🔥"];
  return labels[level] || "Delicato";
}
