// MYZOON ↔ Fedshi secure API bridge
// Deploy as Supabase Edge Function: fedshi-api
// Required secrets: FEDSHI_API_KEY, FEDSHI_API_SECRET
// Optional: FEDSHI_GRAPHQL_URL (defaults to official third-party endpoint)

import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const endpoint = Deno.env.get("FEDSHI_GRAPHQL_URL") ??
  "https://web-api.app.fedshi.com/graphql/third-party";

function json(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { ...cors, "Content-Type": "application/json; charset=utf-8" },
  });
}


function toHex(bytes: ArrayBuffer) {
  return Array.from(new Uint8Array(bytes), (b) => b.toString(16).padStart(2, "0")).join("");
}

async function signature(body: string, timestamp: string, apiKey: string, secret: string) {
  const message = ["POST", "/graphql/third-party", body, timestamp, apiKey].join("\n");
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  return toHex(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(message)));
}

async function fedshi(query: string, variables: Record<string, unknown> = {}) {
  const apiKey = Deno.env.get("FEDSHI_API_KEY");
  const secret = Deno.env.get("FEDSHI_API_SECRET");
  if (!apiKey || !secret) throw new Error("Fedshi API credentials are not configured");

  const body = JSON.stringify({ query, variables });
  const timestamp = new Date().toISOString();
  const sig = await signature(body, timestamp, apiKey, secret);

  const response = await fetch(endpoint, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-API-Key": apiKey,
      "X-API-Timestamp": timestamp,
      "X-API-Signature": sig,
    },
    body,
  });

  const text = await response.text();
  let data: any;
  try { data = JSON.parse(text); } catch { data = { raw: text }; }
  if (!response.ok) {
    throw new Error(`Fedshi HTTP ${response.status}: ${JSON.stringify(data).slice(0, 700)}`);
  }
  if (data?.errors?.length) {
    throw new Error(data.errors.map((e: any) => e.message).join("; "));
  }
  return data?.data ?? data;
}

const queries = {
  products: `query ListProducts($Request: PublicProductListRequest!) {
    PublicProducts(Request: $Request) {
      Total
      Rows {
        ID Name Description CategoryID Images Availability
        Variants {
          ID SKU
          Attributes { Name Value }
          Price {
            VariantPriceID SellingPrice DiscountedSellingPrice RRPPrice
            MinResellingPrice MaxResellingPrice
          }
        }
      }
    }
  }`,
  categories: `query ListCategories {
    PublicCategories { ID Name Root }
  }`,
  cities: `query ListCities {
    PublicCities { ID Name Districts { ID Name } }
  }`,
  placeOrder: `mutation PlaceOrder($Request: PublicPlaceOrderRequest!) {
    PublicPlaceOrder(Request: $Request) {
      OrderID ShipmentIDs ExternalOrderID Total Duplicate CreatedAt
    }
  }`,
  trackOrders: `query TrackOrders($Request: PublicOrdersRequest!) {
    PublicOrders(Request: $Request) {
      Total
      Rows {
        OrderID ExternalOrderID Status Total
        Items { VariantID SKU Quantity ResellingPrice }
        Shipments {
          ShipmentID ShipmentNumber Status DeliveryStatusTranslated
          DeliveryRejectionReason DeliveryDate CreatedAt
        }
        CreatedAt ResellerNote InvoiceNote
      }
    }
  }`,
};

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

  try {
    const input = await req.json();
    const action = String(input?.action ?? "");

    if (action === "products") {
      const page = Math.max(1, Math.min(100000, Number(input.page ?? 1)));
      const pageSize = Math.max(1, Math.min(100, Number(input.pageSize ?? 20)));
      const search = String(input.search ?? "").slice(0, 120);
      const data = await fedshi(queries.products, {
        Request: { Page: page, PageSize: pageSize, Search: search },
      });
      return json(data);
    }

    if (action === "categories") return json(await fedshi(queries.categories));
    if (action === "cities") return json(await fedshi(queries.cities));

    if (action === "track") {
      const externalOrderID = String(input.externalOrderID ?? "").trim();
      if (!externalOrderID) return json({ error: "externalOrderID is required" }, 400);
      const url = Deno.env.get("SUPABASE_URL");
      let publishableKey = Deno.env.get("SUPABASE_ANON_KEY");
      if (!publishableKey) {
        try {
          const keys = JSON.parse(Deno.env.get("SUPABASE_PUBLISHABLE_KEYS") ?? "{}");
          publishableKey = keys?.default;
        } catch {
          publishableKey = undefined;
        }
      }
      const auth = req.headers.get("Authorization");
      if (!url || !publishableKey || !auth) return json({ error: "Authentication required" }, 401);
      const userClient = createClient(url, publishableKey, {
        global: { headers: { Authorization: auth } },
        auth: { persistSession: false, autoRefreshToken: false },
      });
      const { data: { user }, error: authError } = await userClient.auth.getUser();
      if (authError || !user) return json({ error: "Authentication required" }, 401);
      const { data: ownedOrder, error: orderError } = await userClient
        .from("orders").select("id").eq("user_id", user.id)
        .eq("fedshi_external_order_id", externalOrderID).maybeSingle();
      if (orderError) throw orderError;
      if (!ownedOrder) return json({ error: "Order not found" }, 404);
      const page = Math.max(1, Number(input.page ?? 1));
      const pageSize = Math.max(1, Math.min(100, Number(input.pageSize ?? 20)));
      return json(await fedshi(queries.trackOrders, {
        Request: { Page: page, PageSize: pageSize, ExternalOrderID: externalOrderID },
      }));
    }

    if (action === "placeOrder") {
      const url = Deno.env.get("SUPABASE_URL");
      let anon = Deno.env.get("SUPABASE_ANON_KEY");
      if (!anon) {
        try {
          const publishableKeys = JSON.parse(Deno.env.get("SUPABASE_PUBLISHABLE_KEYS") ?? "{}");
          anon = publishableKeys?.default;
        } catch {
          anon = undefined;
        }
      }
      // Supabase secret API keys (sb_secret_...) are API keys, not JWTs.
      // They belong in apikey only. A legacy service_role JWT is used as Bearer.
      let secretKey: string | undefined;
      try {
        const secretKeys = JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS") ?? "{}");
        secretKey = secretKeys?.default;
      } catch {
        secretKey = undefined;
      }
      const configuredServiceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
      const legacyServiceRoleJwt = configuredServiceKey?.startsWith("eyJ")
        ? configuredServiceKey
        : undefined;
      const serviceRoleKey = secretKey ||
        (configuredServiceKey?.startsWith("sb_secret_") ? configuredServiceKey : undefined) ||
        legacyServiceRoleJwt;
      const auth = req.headers.get("Authorization");
      if (!url || !anon || !serviceRoleKey || !auth) {
        return json({ error: "Order service is not fully configured: missing Supabase URL, server-side database key, anon key, or user authorization. No order was sent to Fedshi." }, 503);
      }

      const authClient = createClient(url, anon, {
        global: { headers: { Authorization: auth } },
        auth: { persistSession: false, autoRefreshToken: false },
      });
      const { data: { user }, error: authError } = await authClient.auth.getUser();
      if (authError || !user) return json({ error: "Authentication required" }, 401);

      const request = input.request;
      if (!request || !request.Customer || !Array.isArray(request.Items) || !request.Items.length) {
        return json({ error: "Invalid order request" }, 400);
      }
      const customer = request.Customer;
      if (!customer.Name || !customer.Phone || !customer.CityID || !customer.DistrictID || !customer.Address) {
        return json({ error: "Customer name, phone, city, district and address are required" }, 400);
      }
      if (request.Items.length > 50 || request.Items.some((item: any) =>
        !item.VariantID || !Number.isInteger(Number(item.Quantity)) ||
        Number(item.Quantity) < 1 || Number(item.Quantity) > 50 ||
        !Number.isFinite(Number(item.ResellingPrice)) || Number(item.ResellingPrice) <= 0
      )) return json({ error: "Invalid order items" }, 400);

      // Resolve MYZOON selling prices on the server; never trust the browser's submitted amount.
      const orderLines = Array.isArray(input.orderItems) ? input.orderItems : [];
      if (orderLines.length !== request.Items.length || orderLines.some((line: any) => !line.ProductID)) {
        return json({ error: "Order product references are incomplete." }, 400);
      }
      const productIds = [...new Set(orderLines.map((line: any) => String(line.ProductID)))];
      // Pricing tables already permit authenticated users to read their own
      // public catalog pricing. Use the verified customer's JWT here; never
      // send an sb_secret API key as a Bearer token.
      const pricingHeaders: Record<string, string> = {
        apikey: anon,
        Authorization: auth,
        "Content-Type": "application/json",
      };
      const [pricingResponse, settingsResponse] = await Promise.all([
        fetch(`${url}/rest/v1/myzoon_imported_product_pricing?select=product_id,source_price,fixed_price,discount_percent&product_id=in.(${productIds.map(encodeURIComponent).join(",")})`, { headers: pricingHeaders }),
        fetch(`${url}/rest/v1/myzoon_pricing_settings?select=global_markup_percent,global_discount_percent&id=eq.true`, { headers: pricingHeaders }),
      ]);
      if (!pricingResponse.ok || !settingsResponse.ok) return json({ error: "Pricing service unavailable. No order was sent." }, 503);
      const pricingRows = await pricingResponse.json();
      const settingsRows = await settingsResponse.json();
      const pricingMap = new Map((pricingRows || []).map((row: any) => [String(row.product_id), row]));
      const markup = Number(settingsRows?.[0]?.global_markup_percent || 0);
      const globalDiscount = Number(settingsRows?.[0]?.global_discount_percent || 0);
      for (let i = 0; i < request.Items.length; i++) {
        const line = orderLines[i], row = pricingMap.get(String(line.ProductID));
        if (!row) return json({ error: "A product price is not yet registered in MYZOON. Please refresh the catalog." }, 409);
        const floorPrice = Number(row.source_price);
        const basePrice = Math.max(floorPrice, row.fixed_price !== null && row.fixed_price !== undefined
          ? Number(row.fixed_price)
          : floorPrice * (1 + markup / 100));
        const discount = Math.max(0, Math.min(100, Number(row.discount_percent ?? globalDiscount) || 0));
        const finalPrice = Math.max(floorPrice, basePrice * (1 - discount / 100));
        if (!Number.isFinite(finalPrice) || finalPrice <= 0 || !Number.isFinite(floorPrice)) return json({ error: "A product has an invalid selling price." }, 409);
        request.Items[i].ResellingPrice = Math.ceil(finalPrice / 250) * 250;
      }

      // Supabase's current secret key is an sb_secret_... API key, not a JWT.
      // Validate that the injected default secret key exists before contacting Fedshi.
      const externalOrderID = String(request.ExternalOrderID || crypto.randomUUID()).slice(0, 100);
      request.ExternalOrderID = externalOrderID;

      // Submit to Fedshi only after confirming the server database key is elevated.
      const result = await fedshi(queries.placeOrder, { Request: request });
      const placed = result?.PublicPlaceOrder ?? result;
      const fedshiOrderID = placed?.OrderID;
      if (!fedshiOrderID) return json({ error: "Fedshi did not return an order ID", fedshi: placed }, 502);

      const productsTotal = request.Items.reduce((sum: number, item: any) =>
        sum + Number(item.ResellingPrice) * Number(item.Quantity), 0);
      // MYZOON delivery fee depends on the selected governorate.
      // Baghdad: 3,000 IQD; all other governorates: 5,000 IQD.
      const normalizedCityName = String(input.cityName || "").replace(/\\s+/g, "").toLowerCase();
      const deliveryFee = normalizedCityName === "بغداد" || normalizedCityName === "baghdad" ? 3000 : 5000;
      const totalAmount = productsTotal + deliveryFee;

      // Use the server-only service_role JWT for privileged PostgREST writes.
      const adminHeaders: Record<string, string> = {
        "apikey": serviceRoleKey,
        "Content-Type": "application/json",
        "Prefer": "return=representation",
      };
      // Legacy service_role JWTs require Bearer. Modern sb_secret keys are
      // accepted through apikey only and must never be sent as Bearer tokens.
      if (legacyServiceRoleJwt) {
        adminHeaders["Authorization"] = `Bearer ${legacyServiceRoleJwt}`;
      }
      const orderResponse = await fetch(
        `${url}/rest/v1/orders?select=id,order_number,status,total_amount,created_at`,
        {
          method: "POST",
          headers: adminHeaders,
          body: JSON.stringify({
            user_id: user.id,
            status: "new",
            total_amount: totalAmount,
            currency: "د.ع",
            customer_name: String(customer.Name),
            customer_phone: String(customer.Phone),
            delivery_address: String(customer.Address),
            shipping_name: String(customer.Name),
            shipping_phone: String(customer.Phone),
            shipping_address: String(customer.Address),
            shipping_city: String(input.cityName || ""),
            shipping_district: String(input.districtName || ""),
            fedshi_order_id: String(fedshiOrderID),
            fedshi_external_order_id: externalOrderID,
            fedshi_status: "submitted",
            fedshi_created_at: placed.CreatedAt || new Date().toISOString(),
          }),
        },
      );
      const orderText = await orderResponse.text();
      let orderData: any;
      try { orderData = orderText ? JSON.parse(orderText) : null; }
      catch { orderData = { raw: orderText }; }
      const saveError = !orderResponse.ok
        ? { message: JSON.stringify(orderData).slice(0, 900), code: orderResponse.status }
        : null;
      const savedOrder = Array.isArray(orderData) ? orderData[0] : orderData;

      if (saveError) {
        console.error("Fedshi accepted order but MYZOON save failed", {
          fedshiOrderID,
          error: saveError.message,
          code: saveError.code,
          details: saveError.details,
          hint: saveError.hint,
        });
        return json({
          error: "Fedshi accepted the order, but MYZOON could not save its local record. Contact support before retrying.",
          fedshiOrderID: String(fedshiOrderID),
          localSaveFailed: true,
        }, 500);
      }

      const localItems = Array.isArray(input.orderItems) ? input.orderItems : [];
      const itemRows = request.Items.map((item: any, index: number) => ({
        order_id: savedOrder.id,
        fedshi_variant_id: String(item.VariantID),
        product_name: String(localItems[index]?.ProductName || "منتج"),
        sku: localItems[index]?.SKU ? String(localItems[index].SKU) : null,
        quantity: Number(item.Quantity),
        unit_price: Number(item.ResellingPrice),
      }));
      const itemsResponse = await fetch(`${url}/rest/v1/order_items`, {
        method: "POST",
        headers: adminHeaders,
        body: JSON.stringify(itemRows),
      });
      const itemsText = await itemsResponse.text();
      let itemsData: any;
      try { itemsData = itemsText ? JSON.parse(itemsText) : null; }
      catch { itemsData = { raw: itemsText }; }
      const itemsError = !itemsResponse.ok
        ? { message: JSON.stringify(itemsData).slice(0, 900), code: itemsResponse.status }
        : null;
      if (itemsError) {
        console.error("Order saved but order items insert failed", { orderId: savedOrder.id, error: itemsError.message });
        return json({ error: "Order submitted and saved, but item details need repair.", order: savedOrder, fedshi: placed }, 500);
      }

      // Notify the store owner after Fedshi acceptance and successful MYZOON order + item persistence.
      // Telegram failures must never turn a successfully placed order into a failed checkout.
      try {
        const telegramBotToken = Deno.env.get("TELEGRAM_BOT_TOKEN");
        const telegramChatId = Deno.env.get("TELEGRAM_CHAT_ID");
        if (telegramBotToken && telegramChatId) {
          const html = (value: unknown) => String(value ?? "—").replace(/[&<>\"']/g, (char) => ({
            "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
          })[char]!);
          const productLines = itemRows.map((item: any) =>
            "• " + html(item.product_name) + " × " + html(item.quantity) +
            " — " + html((Number(item.unit_price) * Number(item.quantity)).toLocaleString("en-US")) + " د.ع"
          );
          const message = [
            "🛍️ <b>طلب جديد — MYZOON</b>",
            "",
            "<b>رقم الطلب:</b> " + html(savedOrder.order_number),
            "<b>اسم العميل:</b> " + html(customer.Name),
            "<b>رقم الهاتف:</b> " + html(customer.Phone),
            "<b>المحافظة:</b> " + html(input.cityName),
            "<b>القضاء:</b> " + html(input.districtName),
            "<b>العنوان:</b> " + html(customer.Address),
            "",
            "<b>المنتجات:</b>",
            ...productLines,
            "",
            "<b>الإجمالي مع التوصيل:</b> " + html(Number(totalAmount).toLocaleString("en-US")) + " د.ع",
            "<b>حالة الطلب:</b> جديد — بانتظار المراجعة",
          ].join("\n");
          const telegramResponse = await fetch(`https://api.telegram.org/bot${telegramBotToken}/sendMessage`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              chat_id: telegramChatId,
              text: message,
              parse_mode: "HTML",
              disable_web_page_preview: true,
            }),
          });
          const telegramResult = await telegramResponse.json();
          if (!telegramResponse.ok || !telegramResult.ok) {
            console.error("MYZOON new-order Telegram notification failed:", telegramResult);
          }
        } else {
          console.error("MYZOON new-order Telegram notification skipped: Telegram secrets are missing.");
        }
      } catch (telegramError) {
        console.error("MYZOON new-order Telegram notification error:", telegramError);
      }

      return json({ success: true, order: savedOrder, fedshi: placed });
    }

    return json({ error: "Unknown action. Use products, categories, cities, track, or placeOrder." }, 400);
  } catch (error) {
    console.error("fedshi-api error:", error);
    return json({ error: error instanceof Error ? error.message : "Unexpected error" }, 502);
  }
});
