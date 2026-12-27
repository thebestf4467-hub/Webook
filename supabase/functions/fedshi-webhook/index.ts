const FEDSHI_SECRET = Deno.env.get("FEDSHI_WEBHOOK_SECRET")!;
const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const CONFIGURED_SERVICE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
const LEGACY_SERVICE_ROLE_JWT = CONFIGURED_SERVICE_KEY?.startsWith("eyJ")
  ? CONFIGURED_SERVICE_KEY
  : undefined;
const SERVICE_KEY = (() => {
  try {
    const keys = JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS") ?? "{}");
    const secretKey = String(keys?.default ?? "");
    if (secretKey) return secretKey;
  } catch {
    // Fall back to the explicitly configured service key below.
  }
  if (CONFIGURED_SERVICE_KEY?.startsWith("sb_secret_")) return CONFIGURED_SERVICE_KEY;
  return LEGACY_SERVICE_ROLE_JWT ?? "";
})();

const encoder = new TextEncoder();

function hex(bytes: Uint8Array) {
  return Array.from(bytes, b => b.toString(16).padStart(2, "0")).join("");
}

async function sign(secret: string, message: string) {
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  return hex(new Uint8Array(
    await crypto.subtle.sign("HMAC", key, encoder.encode(message))
  ));
}

function safeEqual(a: string, b: string) {
  if (a.length !== b.length) return false;
  let result = 0;
  for (let i = 0; i < a.length; i++) {
    result |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return result === 0;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok");
  }

  if (req.method !== "POST") {
    return Response.json({ error: "method_not_allowed" }, { status: 405 });
  }

  try {
    if (!FEDSHI_SECRET || !SUPABASE_URL || !SERVICE_KEY) {
      throw new Error("Missing server configuration");
    }

    const timestamp = req.headers.get("X-Fedshi-Timestamp") || "";
    const signature = (req.headers.get("X-Fedshi-Signature") || "").toLowerCase();
    const deliveryId = req.headers.get("X-Fedshi-Delivery-ID") || "";
    const event = req.headers.get("X-Fedshi-Event") || "";

    const sentAt = Date.parse(timestamp);
    if (!timestamp || !Number.isFinite(sentAt) ||
        Math.abs(Date.now() - sentAt) > 5 * 60 * 1000) {
      return Response.json({ error: "invalid_or_expired_timestamp" }, { status: 401 });
    }

    if (!deliveryId || !event || !signature) {
      return Response.json({ error: "missing_headers" }, { status: 400 });
    }

    const rawBody = await req.text();
    const expected = await sign(
      FEDSHI_SECRET,
      `${timestamp}.${rawBody}`
    );

    if (!safeEqual(signature, expected)) {
      return Response.json({ error: "invalid_signature" }, { status: 401 });
    }

    let payload: unknown;
    try {
      payload = JSON.parse(rawBody);
    } catch {
      return Response.json({ error: "invalid_json" }, { status: 400 });
    }

    const response = await fetch(
      `${SUPABASE_URL}/rest/v1/fedshi_webhook_events?on_conflict=delivery_id`,
      {
        method: "POST",
        headers: {
          apikey: SERVICE_KEY,
          ...(LEGACY_SERVICE_ROLE_JWT ? { Authorization: `Bearer ${LEGACY_SERVICE_ROLE_JWT}` } : {}),
          "Content-Type": "application/json",
          Prefer: "resolution=ignore-duplicates,return=minimal"
        },
        body: JSON.stringify({
          delivery_id: deliveryId,
          event,
          payload
        })
      }
    );

    if (!response.ok) {
      const detail = await response.text();
      console.error("Webhook database error:", detail);
      return Response.json({ error: "database_error" }, { status: 500 });
    }

    const body = payload as any;
    const details = body?.data || {};
    const fedshiOrderId = String(details.order_id || "").trim();
    const externalOrderId = String(details.external_order_id || "").trim();
    const rawStatus = String(details.status || "").trim().toLowerCase().replace(/[ -]+/g, "_");
    const isOrderEvent = event.startsWith("order.");
    // Fedshi sends the canceled flag as a JSON boolean in some events and as
    // the strings "true"/"false" in others. Normalize both forms.
    const canceledFlag = details.canceled === true ||
      String(details.canceled ?? "").trim().toLowerCase() === "true" ||
      details.canceled === 1;
    // Shipment-level "canceled" events do not always mean the whole order was canceled.
    const isCanceled = canceledFlag ||
      (isOrderEvent && ["cancelled", "canceled"].includes(rawStatus));
    let mappedStatus = "";
    if (isCanceled) mappedStatus = "cancelled";
    else if (["new", "pending", "created"].includes(rawStatus)) mappedStatus = "new";
    else if (["preparing", "confirmed", "processing", "in_progress"].includes(rawStatus)) mappedStatus = "preparing";
    else if (["shipped", "dispatched"].includes(rawStatus)) mappedStatus = "shipped";
    else if (["out_for_delivery", "in_transit", "delivery_in_progress"].includes(rawStatus)) mappedStatus = "in_transit";
    else if (["delivered", "completed"].includes(rawStatus)) mappedStatus = "delivered";
    if (event.startsWith("shipment.") && ["cancelled", "canceled"].includes(rawStatus) && !canceledFlag) mappedStatus = "";
    if (mappedStatus && (fedshiOrderId || externalOrderId)) {
      const filters = fedshiOrderId
        ? `fedshi_order_id=eq.${encodeURIComponent(fedshiOrderId)}`
        : `fedshi_external_order_id=eq.${encodeURIComponent(externalOrderId)}`;
      // Ignore delayed/out-of-order Fedshi events that would move an order
      // backwards (for example, "processing" arriving after "shipped").
      const allowedPrevious: Record<string, string[]> = {
        new: ["new"],
        preparing: ["new", "preparing"],
        shipped: ["new", "preparing", "shipped"],
        in_transit: ["new", "preparing", "shipped", "in_transit"],
        delivered: ["new", "preparing", "shipped", "in_transit", "delivered"],
      };
      const statusGuard = mappedStatus === "cancelled"
        ? ""
        : `&status=in.(${(allowedPrevious[mappedStatus] || []).join(",")})`;
      const updateResponse = await fetch(`${SUPABASE_URL}/rest/v1/orders?${filters}${statusGuard}`, {
        method: "PATCH",
        headers: {
          apikey: SERVICE_KEY,
          ...(LEGACY_SERVICE_ROLE_JWT ? { Authorization: `Bearer ${LEGACY_SERVICE_ROLE_JWT}` } : {}),
          "Content-Type": "application/json",
          Prefer: "return=minimal"
        },
        body: JSON.stringify({ status: mappedStatus, fedshi_status: rawStatus || mappedStatus, updated_at: new Date().toISOString() })
      });
      if (!updateResponse.ok) {
        console.error("Order status sync error:", await updateResponse.text());
        return Response.json({ error: "order_status_sync_failed" }, { status: 500 });
      }
    }

    return Response.json({ received: true }, { status: 200 });
  } catch (error) {
    console.error("Fedshi webhook error:", error);
    return Response.json({ error: "server_error" }, { status: 500 });
  }
});