import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import * as webpush from "jsr:@negrel/webpush";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { ...cors, "Content-Type": "application/json" } });

const URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const PUBLIC_KEY = Deno.env.get("VAPID_PUBLIC_KEY")!;
const PRIVATE_KEY = Deno.env.get("VAPID_PRIVATE_KEY")!;
const SUBJECT = Deno.env.get("VAPID_SUBJECT")!;
function getAnonKey() {
  const direct = Deno.env.get("SUPABASE_ANON_KEY") ?? Deno.env.get("SUPABASE_PUBLISHABLE_KEY");
  if (direct) return direct;
  try { return JSON.parse(Deno.env.get("SUPABASE_PUBLISHABLE_KEYS") ?? "{}")?.default ?? ""; }
  catch { return ""; }
}
const ANON_KEY = getAnonKey();
const service = createClient(URL, SERVICE_KEY, { auth: { persistSession: false, autoRefreshToken: false } });

function decodeBase64Url(value: string): Uint8Array {
  const base64 = value.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - value.length % 4) % 4);
  return Uint8Array.from(atob(base64), c => c.charCodeAt(0));
}
function encodeBase64Url(value: Uint8Array): string {
  let binary = "";
  for (const byte of value) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}
async function getPushServer() {
  if (!PUBLIC_KEY || !PRIVATE_KEY || !SUBJECT) throw new Error("VAPID secrets are missing");
  const rawPublic = decodeBase64Url(PUBLIC_KEY);
  if (rawPublic.length !== 65 || rawPublic[0] !== 4) throw new Error("Invalid VAPID public key");
  const publicJwk = {
    kty: "EC", crv: "P-256",
    x: encodeBase64Url(rawPublic.slice(1, 33)),
    y: encodeBase64Url(rawPublic.slice(33, 65)),
    ext: true, key_ops: ["verify"],
  };
  const privateJwk = {
    ...publicJwk,
    d: encodeBase64Url(decodeBase64Url(PRIVATE_KEY)),
    key_ops: ["sign"],
  };
  const vapidKeys = await webpush.importVapidKeys({
    publicKey: publicJwk,
    privateKey: privateJwk,
  }, { extractable: false });
  return await webpush.ApplicationServer.new({ contactInformation: SUBJECT, vapidKeys });
}

async function sendToAdmins(payload: Record<string, unknown>) {
  const { data: rows, error } = await service.from("admin_push_subscriptions")
    .select("id,endpoint,p256dh,auth").eq("enabled", true);
  if (error) throw error;
  if (!rows?.length) return { sent: 0, removed: 0 };
  const appServer = await getPushServer();
  let sent = 0, removed = 0;
  for (const row of rows) {
    try {
      await appServer.subscribe({ endpoint: row.endpoint, keys: { p256dh: row.p256dh, auth: row.auth } })
        .pushTextMessage(JSON.stringify(payload), { ttl: 3600, urgency: webpush.Urgency.High });
      sent++;
    } catch (error) {
      const status = (error as any)?.response?.status;
      if (status === 404 || status === 410) {
        await service.from("admin_push_subscriptions").delete().eq("id", row.id);
        removed++;
      } else console.error("Push delivery failed", status, String(error));
    }
  }
  return { sent, removed };
}

async function buildNotification(kind: string, recordId: string) {
  if (kind === "new_order") {
    const { data, error } = await service.from("orders")
      .select("id,order_number,customer_name").eq("id", recordId).single();
    if (error) throw error;
    return { title: "طلب جديد في MYZOON", body: "طلب #" + (data.order_number ?? data.id) + " — " + (data.customer_name ?? "عميل جديد"), url: "/admin/", tag: "myzoon-order-" + data.id };
  }
  const table = kind === "cancellation" ? "cancellation_requests" : "return_requests";
  if (kind !== "cancellation" && kind !== "return") throw new Error("Invalid notification type");
  const { data, error } = await service.from(table).select("id,order_id,reason").eq("id", recordId).single();
  if (error) throw error;
  const { data: order, error: orderError } = await service.from("orders")
    .select("id,order_number").eq("id", data.order_id).single();
  if (orderError) throw orderError;
  const isCancel = kind === "cancellation";
  return {
    title: isCancel ? "طلب إلغاء جديد" : "طلب استرجاع جديد",
    body: "الطلب #" + (order.order_number ?? order.id) + (data.reason ? " — " + String(data.reason).slice(0, 90) : ""),
    url: "/admin/",
    tag: "myzoon-" + kind + "-" + data.id,
  };
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);
  try {
    const authHeader = req.headers.get("Authorization") ?? "";
    const bearer = authHeader.replace(/^Bearer\s+/i, "");
    let SECRET_KEY = "";
    try { SECRET_KEY = JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS") ?? "{}")?.default ?? ""; } catch { SECRET_KEY = ""; }
    const internalHeader = req.headers.get("x-internal-key") ?? "";
    const isInternal = Boolean((SERVICE_KEY && (bearer === SERVICE_KEY || internalHeader === SERVICE_KEY)) || (SECRET_KEY && internalHeader === SECRET_KEY));
    const input = await req.json();
    const action = String(input?.action ?? "");

    if (action === "visit_alert") {
      if (!ANON_KEY) throw new Error("Supabase public key is missing");
      const publicClient = createClient(URL, ANON_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
      const { data: settings, error: settingsError } = await publicClient.from("myzoon_pricing_settings")
        .select("notify_visit_enabled").eq("id", true).single();
      if (settingsError) throw settingsError;
      if (!settings?.notify_visit_enabled) return json({ success: true, sent: 0, disabled: true });
      const payload = { title: "زيارة جديدة في MYZOON", body: "دخل زائر جديد إلى المتجر.", url: "/", tag: "myzoon-visit-" + new Date().toISOString().slice(0, 13) };
      return json({ success: true, ...(await sendToAdmins(payload)) });
    }

    if (action === "subscribe") {
      if (isInternal || !bearer || !ANON_KEY) return json({ error: "Admin login required" }, 401);
      const userClient = createClient(URL, ANON_KEY, { global: { headers: { Authorization: authHeader } }, auth: { persistSession: false, autoRefreshToken: false } });
      const { data: { user }, error: authError } = await userClient.auth.getUser();
      if (authError || !user || (user.email ?? "").toLowerCase() !== "thebestf4467@gmail.com") return json({ error: "Admin access denied" }, 403);
      const { error: adminError } = await userClient.rpc("myzoon_admin_overview");
      if (adminError) return json({ error: "Admin access denied" }, 403);
      const sub = input.subscription;
      if (!sub?.endpoint?.startsWith("https://") || !sub?.keys?.p256dh || !sub?.keys?.auth) return json({ error: "Invalid push subscription" }, 400);
      const { error } = await service.from("admin_push_subscriptions").upsert({
        user_id: user.id, endpoint: sub.endpoint, p256dh: sub.keys.p256dh, auth: sub.keys.auth, enabled: true, last_seen_at: new Date().toISOString(),
      }, { onConflict: "endpoint" });
      if (error) throw error;
      return json({ success: true });
    }

    let kind = "", recordId = "";
    if (action === "send") {
      if (!isInternal) return json({ error: "Internal authorization required" }, 401);
      kind = String(input.kind ?? "");
      recordId = String(input.record_id ?? "");
    } else if (action === "notify_request") {
      if (isInternal || !bearer || !ANON_KEY) return json({ error: "Customer login required" }, 401);
      const userClient = createClient(URL, ANON_KEY, { global: { headers: { Authorization: authHeader } }, auth: { persistSession: false, autoRefreshToken: false } });
      const { data: { user }, error: authError } = await userClient.auth.getUser();
      if (authError || !user) return json({ error: "Authentication required" }, 401);
      kind = String(input.kind ?? "");
      recordId = String(input.record_id ?? "");
      const table = kind === "cancellation" ? "cancellation_requests" : kind === "return" ? "return_requests" : "";
      if (!table || !recordId) return json({ error: "Invalid request" }, 400);
      const { data, error } = await userClient.from(table).select("id").eq("id", recordId).eq("user_id", user.id).single();
      if (error || !data) return json({ error: "Request not found" }, 404);
    } else return json({ error: "Unknown action" }, 400);

    if (!recordId || !["new_order", "cancellation", "return"].includes(kind)) return json({ error: "Invalid notification" }, 400);
    const payload = await buildNotification(kind, recordId);
    return json({ success: true, ...(await sendToAdmins(payload)) });
  } catch (error) {
    console.error("admin-push error:", error);
    return json({ error: error instanceof Error ? error.message : "Unexpected error" }, 500);
  }
});
