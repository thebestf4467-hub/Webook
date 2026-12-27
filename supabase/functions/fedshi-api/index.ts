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

function getJwtRole(token: string): string | null {
  const parts = token.split(".");
  if (parts.length !== 3) return null;
  try {
    const payload = parts[1].replace(/-/g, "+").replace(/_/g, "/");
    const padded = payload.padEnd(Math.ceil(payload.length / 4) * 4, "=");
    const claims = JSON.parse(atob(padded));
    return typeof claims.role === "string" ? claims.role : null;
  } catch {
    return null;
  }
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
      const page = Math.max(1, Number(input.page ?? 1));
      const pageSize = Math.max(1, Math.min(100, Number(input.pageSize ?? 20)));
      return json(await fedshi(queries.trackOrders, {
        Request: { Page: page, PageSize: pageSize, ExternalOrderID: externalOrderID },
      }));
    }

    if (action === "placeOrder") {
      const url = Deno.env.get("SUPABASE_URL");
      const anon = Deno.env.get("SUPABASE_ANON_KEY");
      const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
      const auth = req.headers.get("Authorization");
      if (!url || !anon || !serviceKey || !auth) {
        return json({ error: "Order service is not fully configured" }, 503);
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

      // Verify the server key before sending anything to Fedshi. This prevents
      // accepting a supplier order when MYZOON cannot write its local record.
      const serviceRole = getJwtRole(serviceKey);
      if (serviceRole !== "service_role") {
        console.error("Invalid Supabase service key role; order was NOT sent to Fedshi", {
          detectedRole: serviceRole,
          isJwt: serviceKey.split(".").length === 3,
        });
        return json({
          error: "MYZOON server database key is not a valid service_role key. The order was not sent to Fedshi.",
          code: "INVALID_SERVICE_ROLE_KEY",
          orderSubmitted: false,
        }, 503);
      }

      const externalOrderID = String(request.ExternalOrderID || crypto.randomUUID()).slice(0, 100);
      request.ExternalOrderID = externalOrderID;

      // Submit to Fedshi only after confirming the server database key is elevated.
      const result = await fedshi(queries.placeOrder, { Request: request });
      const placed = result?.PublicPlaceOrder ?? result;
      const fedshiOrderID = placed?.OrderID;
      if (!fedshiOrderID) return json({ error: "Fedshi did not return an order ID", fedshi: placed }, 502);

      // Force the server-side service key on every PostgREST request.
      // Do not allow the customer's JWT to become the database role for admin writes.
      const adminClient = createClient(url, serviceKey, {
        global: {
          headers: {
            apikey: serviceKey,
            Authorization: `Bearer ${serviceKey}`,
          },
        },
        auth: { persistSession: false, autoRefreshToken: false },
      });
      const totalAmount = request.Items.reduce((sum: number, item: any) =>
        sum + Number(item.ResellingPrice) * Number(item.Quantity), 0);

      const { data: savedOrder, error: saveError } = await adminClient
        .from("orders")
        .insert({
          user_id: user.id,
          status: "confirmed",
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
        })
        .select("id,order_number,status,total_amount,created_at")
        .single();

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
      const { error: itemsError } = await adminClient.from("order_items").insert(itemRows);
      if (itemsError) {
        console.error("Order saved but order items insert failed", { orderId: savedOrder.id, error: itemsError.message });
        return json({ error: "Order submitted and saved, but item details need repair.", order: savedOrder, fedshi: placed }, 500);
      }

      return json({ success: true, order: savedOrder, fedshi: placed });
    }

    return json({ error: "Unknown action. Use products, categories, cities, track, or placeOrder." }, 400);
  } catch (error) {
    console.error("fedshi-api error:", error);
    return json({ error: error instanceof Error ? error.message : "Unexpected error" }, 502);
  }
});
