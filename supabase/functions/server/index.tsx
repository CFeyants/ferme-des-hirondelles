import { Hono } from "npm:hono@5.0.5";
import { cors } from "npm:hono@5.0.5/cors";
import { logger } from "npm:hono@5.0.5/logger";
import { supabase } from "./client.ts";
import * as kv from "./kv_store.tsx";
import { belongsTo, buildOrder, buildOrderUpdate, parseCustomer, parseLines, ValidationError } from "./orders.ts";
import { syncTill, tillApi } from "./loyverse.ts";
import { createOrder, fetchProducts, OrderCancelledError, rpc, StockError, updateOrder } from "./stock.ts";

const app = new Hono();

// À garder identique à is_admin_account() dans supabase/migrations/products.sql
const ADMIN_EMAILS = ['cedricfeyants@gmail.com', 'francoisderidder1995@gmail.com'];

interface Caller {
  id: string;
  email: string;
  isAdmin: boolean;
}

// Niveau de connexion inscrit dans la session : "aal2" après la double vérification.
// À lire seulement une fois la session validée par Supabase.
const assuranceLevel = (token: string): string | undefined => {
  const payload = token.split(".")[1].replaceAll("-", "+").replaceAll("_", "/");
  return JSON.parse(atob(payload)).aal;
};

// Identifie l'appelant à partir de sa session. La clé publique du site n'est pas
// une session : elle donne null.
// Chaque route doit appeler getCaller elle-même : la vérification automatique de Supabase
// (« Verify JWT ») sera désactivée, car elle ne comprend pas les nouvelles clés.
const getCaller = async (c: any): Promise<Caller | null> => {
  const token = (c.req.header("Authorization") ?? "").replace(/^Bearer\s+/i, "");
  if (!token) return null;
  const { data: { user }, error } = await supabase.auth.getUser(token);
  if (error || !user?.email || !user.email_confirmed_at) return null;
  const email = user.email.toLowerCase();
  return { id: user.id, email, isAdmin: ADMIN_EMAILS.includes(email) && assuranceLevel(token) === "aal2" };
};

const serverError = (c: any, label: string, error: unknown) => {
  console.error(label, error);
  return c.json({ error: "Internal error" }, 500);
};

// Enable logger
app.use('*', logger(console.log));

// Enable CORS for all routes and methods
app.use(
  "/*",
  cors({
    origin: "*",
    allowHeaders: ["Content-Type", "Authorization"],
    allowMethods: ["GET", "POST", "PATCH", "OPTIONS"],
    exposeHeaders: ["Content-Length"],
    maxAge: 600,
  }),
);

// Health check endpoint
app.get("/make-server-eb0bde5e/health", (c) => {
  return c.json({ status: "ok" });
});

// Un client crée une commande à son nom
app.post("/make-server-eb0bde5e/orders", async (c) => {
  try {
    const caller = await getCaller(c);
    if (!caller) return c.json({ error: "Unauthorized" }, 401);

    const input = await c.req.json().catch(() => null);
    const customer = parseCustomer(input);
    const lines = parseLines(input);
    const order = buildOrder(customer, lines, await fetchProducts(lines), caller.id);
    await createOrder(order);
    return c.json({ order }, 201);
  } catch (error) {
    // Limite posée par la base, voir supabase/migrations/limit_abuse.sql
    if (error instanceof Error && error.message === "order_rate_limit") {
      return c.json({ error: "Too many orders" }, 429);
    }
    if (error instanceof StockError) return c.json({ error: "insufficient_stock", productId: error.productId }, 409);
    if (error instanceof ValidationError) return c.json({ error: error.message }, 400);
    return serverError(c, "Order Create Error:", error);
  }
});

// Un admin voit toutes les commandes, un client seulement les siennes
app.get("/make-server-eb0bde5e/orders", async (c) => {
  try {
    const caller = await getCaller(c);
    if (!caller) return c.json({ error: "Unauthorized" }, 401);

    const orders = await kv.getByPrefix("order:");
    return c.json({ orders: caller.isAdmin ? orders : orders.filter((o) => belongsTo(o, caller)) });
  } catch (error) {
    return serverError(c, "Orders Get Error:", error);
  }
});

// Seul un admin change le statut ou la préparation d'une commande. Une commande
// annulée ne change plus, car ses produits sont déjà remis en stock.
app.patch("/make-server-eb0bde5e/orders/:id", async (c) => {
  try {
    const caller = await getCaller(c);
    if (!caller) return c.json({ error: "Unauthorized" }, 401);
    if (!caller.isAdmin) return c.json({ error: "Forbidden" }, 403);

    const update = buildOrderUpdate(await c.req.json().catch(() => null));
    const order = await updateOrder(c.req.param("id"), update);
    if (!order) return c.json({ error: "Not found" }, 404);
    return c.json({ order });
  } catch (error) {
    if (error instanceof OrderCancelledError) return c.json({ error: "Order is cancelled" }, 409);
    if (error instanceof ValidationError) return c.json({ error: error.message }, 400);
    return serverError(c, "Order Update Error:", error);
  }
});

// Appelée par la caisse à chaque changement de stock, et toutes les deux minutes par la base.
// Le contenu reçu est ignoré : il sert de sonnette, le vrai stock est relu dans la caisse.
app.post("/make-server-eb0bde5e/till-sync", async (c) => {
  const syncKey = Deno.env.get("TILL_SYNC_KEY");
  const token = Deno.env.get("LOYVERSE_TOKEN");
  if (!syncKey || !token || c.req.query("key") !== syncKey) return c.json({ error: "Unauthorized" }, 401);
  try {
    return c.json(await syncTill(rpc, tillApi({ token, baseUrl: Deno.env.get("LOYVERSE_URL") })));
  } catch (error) {
    // Pas de code d'erreur : après 48 h d'échecs, Loyverse couperait ses notifications.
    // L'erreur est notée dans till_settings et le prochain passage réessaie.
    console.error("Till Sync Error:", error);
    return c.json({ error: "Sync failed" });
  }
});

// Virtual View for N8N Integration
// N8N doit envoyer l'en-tête x-export-key. Sans secret configuré, l'export est fermé.
app.get("/make-server-eb0bde5e/view-orders", async (c) => {
  try {
    const exportKey = Deno.env.get("ORDERS_EXPORT_KEY");
    if (!exportKey || c.req.header("x-export-key") !== exportKey) {
      return c.json({ error: "Unauthorized" }, 401);
    }

    const orders = await kv.getByPrefix("order:");
    
    // Transform orders into a flat format suitable for N8N/Excel
    const flatOrders = orders.map((order: any) => ({
      id: order.id,
      created_at: order.createdAt,
      client_name: order.customerName,
      client_email: order.customerEmail,
      client_phone: order.customerPhone || '',
      pickup_date: order.pickupDate,
      payment_method: order.paymentMethod,
      total: order.total,
      deposit: order.deposit || 0,
      remaining_balance: order.remainingBalance || 0,
      status: order.status,
      is_prepared: order.isPrepared ? 'Oui' : 'Non',
      products_summary: Array.isArray(order.items) 
        ? order.items.map((i: any) => `${i.quantity}x ${i.name}`).join(', ') 
        : '',
      // Include structured items if N8N wants to iterate them
      items: order.items 
    }));
    
    return c.json(flatOrders);
  } catch (error) {
    return serverError(c, "View Orders Error:", error);
  }
});

Deno.serve(app.fetch);
