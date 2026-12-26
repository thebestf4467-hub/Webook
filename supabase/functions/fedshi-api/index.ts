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
  const timestamp = Math.floor(Date.now() / 1000).toString();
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
      const auth = req.headers.get("Authorization");
      if (!url || !anon || !auth) return json({ error: "Authentication required" }, 401);

      const supabase = createClient(url, anon, {
        global: { headers: { Authorization: auth } },
        auth: { persistSession: false, autoRefreshToken: false },
      });
      const { data: { user }, error } = await supabase.auth.getUser();
      if (error || !user) return json({ error: "Authentication required" }, 401);

      const request = input.request;
      if (!request || !request.ExternalOrderID || !request.Customer || !Array.isArray(request.Items) || !request.Items.length) {
        return json({ error: "Invalid order request" }, 400);
      }
      if (request.Items.length > 50 || request.Items.some((item: any) =>
        !item.VariantID || !Number.isInteger(Number(item.Quantity)) ||
        Number(item.Quantity) < 1 || Number(item.Quantity) > 50 ||
        !Number.isFinite(Number(item.ResellingPrice)) || Number(item.ResellingPrice) <= 0
      )) return json({ error: "Invalid order items" }, 400);

      const result = await fedshi(queries.placeOrder, { Request: request });
      return json(result);
    }

    return json({ error: "Unknown action. Use products, categories, cities, track, or placeOrder." }, 400);
  } catch (error) {
    console.error("fedshi-api error:", error);
    return json({ error: error instanceof Error ? error.message : "Unexpected error" }, 502);
  }
});
