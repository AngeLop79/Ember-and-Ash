import { create } from "zustand";
import { isValidFulfillmentDate } from "@/lib/orderDate";

type FeatureStore = {
  whatsappOrderNotifications: boolean;
  acceptingOrders: boolean;
  onlinePaymentsAvailable: boolean;
  fulfillmentDate: string;
  orderSettingsLoaded: boolean;
  loadFeatures: () => Promise<void>;
  setOrderSettings: (
    acceptingOrders: boolean,
    fulfillmentDate: string,
    onlinePaymentsAvailable: boolean,
  ) => void;
};

export const useFeatureStore = create<FeatureStore>((set) => ({
  whatsappOrderNotifications: false,
  acceptingOrders: true,
  onlinePaymentsAvailable: false,
  fulfillmentDate: "2026-12-12",
  orderSettingsLoaded: false,
  loadFeatures: async () => {
    try {
      const response = await fetch("/api/features", { cache: "no-store" });
      const result = await response.json();
      if (
        !response.ok ||
        typeof result.whatsappOrderNotifications !== "boolean" ||
        typeof result.acceptingOrders !== "boolean" ||
        typeof result.onlinePaymentsAvailable !== "boolean" ||
        !isValidFulfillmentDate(result.fulfillmentDate)
      ) {
        throw new Error("Configurazione notifiche non valida.");
      }
      set({
        whatsappOrderNotifications: result.whatsappOrderNotifications,
        acceptingOrders: result.acceptingOrders,
        onlinePaymentsAvailable: result.onlinePaymentsAvailable,
        fulfillmentDate: result.fulfillmentDate,
        orderSettingsLoaded: true,
      });
    } catch (error) {
      set({
        whatsappOrderNotifications: false,
        acceptingOrders: false,
        onlinePaymentsAvailable: false,
        orderSettingsLoaded: false,
      });
      throw new Error("Impossibile caricare le impostazioni del sito.", { cause: error });
    }
  },
  setOrderSettings: (acceptingOrders, fulfillmentDate, onlinePaymentsAvailable) =>
    set({
      acceptingOrders,
      fulfillmentDate,
      onlinePaymentsAvailable,
      orderSettingsLoaded: true,
    }),
}));
