import { whatsappOrderNotificationsEnabled } from "@/lib/features";
import { getOrderSettings } from "@/lib/orderSettings";
import { sumUpIsConfigured } from "@/lib/sumup";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET() {
  try {
    const settings = await getOrderSettings();
    return Response.json(
      {
        whatsappOrderNotifications: whatsappOrderNotificationsEnabled(),
        onlinePaymentsAvailable:
          settings.onlinePaymentsEnabled && sumUpIsConfigured(),
        ...settings,
      },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    console.error("Failed to load public features and order settings.", error);
    return Response.json(
      { error: "Impossibile caricare le impostazioni del sito." },
      { status: 503, headers: { "Cache-Control": "no-store" } },
    );
  }
}
