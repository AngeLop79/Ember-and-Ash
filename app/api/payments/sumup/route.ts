import { confirmSumUpCheckout, SumUpError } from "@/lib/sumup";

export const runtime = "nodejs";

export async function POST(request: Request) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return new Response(null, { status: 400 });
  }
  if (
    typeof body !== "object" ||
    body === null ||
    !("id" in body) ||
    typeof body.id !== "string" ||
    body.id.length > 100
  ) {
    return new Response(null, { status: 400 });
  }
  if (!("event_type" in body) || body.event_type !== "CHECKOUT_STATUS_CHANGED") {
    return new Response(null, { status: 204 });
  }
  try {
    await confirmSumUpCheckout(body.id);
    return new Response(null, { status: 204 });
  } catch (error) {
    console.error("Failed to confirm SumUp checkout notification.", error);
    return new Response(null, {
      status: error instanceof SumUpError ? 503 : 500,
    });
  }
}
