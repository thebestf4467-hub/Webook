import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });

const escapeHtml = (value: unknown) =>
  String(value ?? "—").replace(/[&<>"']/g, (char) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  })[char]!);

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

  try {
    const payload = await req.json();

    const supabaseUrl = Deno.env.get("SUPABASE_URL");
    const anonKey = Deno.env.get("SUPABASE_ANON_KEY") ?? Deno.env.get("SUPABASE_PUBLISHABLE_KEY");
    const botToken = Deno.env.get("TELEGRAM_BOT_TOKEN");
    const chatId = Deno.env.get("TELEGRAM_CHAT_ID");
    if (!supabaseUrl || !anonKey || !botToken || !chatId) {
      console.error("Telegram notification configuration is incomplete.");
      return json({ error: "Server configuration incomplete" }, 500);
    }

    // Test requests use a dedicated secret header; normal customer requests still require a valid Supabase user JWT.
    if (payload?.test === true) {
      const expectedTestSecret = Deno.env.get("TELEGRAM_TEST_SECRET");
      const suppliedTestSecret = req.headers.get("x-test-secret");
      if (!expectedTestSecret || suppliedTestSecret !== expectedTestSecret) {
        return json({ error: "Unauthorized test request" }, 401);
      }
      const testMessage = "✅ <b>MYZOON — اختبار الإشعارات</b>\\n\\nتم الاتصال بالبوت بنجاح. هذه رسالة تجريبية ولا تخص أي طلب عميل.";
      const testResponse = await fetch(`https://api.telegram.org/bot${botToken}/sendMessage`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ chat_id: chatId, text: testMessage, parse_mode: "HTML", disable_web_page_preview: true }),
      });
      const testResult = await testResponse.json();
      if (!testResponse.ok || !testResult.ok) {
        console.error("Telegram test delivery failed:", testResult);
        return json({ error: "Telegram test delivery failed" }, 502);
      }
      return json({ sent: true, test: true });
    }

    const authorization = req.headers.get("Authorization");
    if (!authorization?.startsWith("Bearer ")) return json({ error: "Unauthorized" }, 401);
    const authClient = createClient(supabaseUrl, anonKey, {
      global: { headers: { Authorization: authorization } },
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data: authData, error: authError } = await authClient.auth.getUser();
    if (authError || !authData.user) return json({ error: "Unauthorized" }, 401);
    const requestId = String(payload?.request_id ?? "").trim();
    if (!requestId || requestId.length > 100) return json({ error: "Invalid request_id" }, 400);

    // Read only the authenticated customer's own cancellation request.
    const { data: cancellation, error: fetchError } = await authClient
      .from("cancellation_requests")
      .select("id,order_id,user_id,reason,status,created_at,orders(order_number,shipping_name,shipping_phone,total_amount)")
      .eq("id", requestId)
      .eq("user_id", authData.user.id)
      .maybeSingle();

    if (fetchError) {
      console.error("Unable to load cancellation request:", fetchError.message);
      return json({ error: "Unable to load request" }, 500);
    }
    if (!cancellation || cancellation.status !== "requested") {
      return json({ error: "Request not found or not eligible" }, 404);
    }

    const order = Array.isArray(cancellation.orders) ? cancellation.orders[0] : cancellation.orders;
    const message = [
      "🟠 <b>طلب إلغاء جديد — MYZOON</b>",
      "",
      "<b>رقم الطلب:</b> " + escapeHtml(order?.order_number ?? cancellation.order_id),
      "<b>الاسم:</b> " + escapeHtml(order?.shipping_name),
      "<b>الهاتف:</b> " + escapeHtml(order?.shipping_phone),
      "<b>المبلغ:</b> " + escapeHtml(order?.total_amount),
      "<b>البريد:</b> " + escapeHtml(authData.user.email),
      "<b>سبب الإلغاء:</b> " + escapeHtml(cancellation.reason),
      "",
      "⚠️ هذا طلب إلغاء للمراجعة فقط. يجب إلغاء الطلب يدوياً في Fedshi أولاً، ثم تحديث حالته من لوحة MYZOON.",
    ].join("\n");

    const telegramResponse = await fetch(`https://api.telegram.org/bot${botToken}/sendMessage`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ chat_id: chatId, text: message, parse_mode: "HTML", disable_web_page_preview: true }),
    });
    const telegramResult = await telegramResponse.json();
    if (!telegramResponse.ok || !telegramResult.ok) {
      console.error("Telegram API rejected cancellation notice:", telegramResult);
      return json({ error: "Telegram delivery failed" }, 502);
    }
    return json({ sent: true });
  } catch (error) {
    console.error("Cancellation Telegram notification error:", error);
    return json({ error: "Internal server error" }, 500);
  }
});
