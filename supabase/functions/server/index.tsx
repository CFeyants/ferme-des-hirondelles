import { Hono } from "npm:hono@5.0.5";
import { cors } from "npm:hono@5.0.5/cors";
import { logger } from "npm:hono@5.0.5/logger";
import { supabase } from "./client.ts";
import * as kv from "./kv_store.tsx";
import { createCampaignDraft, newsletterReady, sendEmail } from "./brevo.ts";
import { monthlyCampaign, parseProductIds } from "./campaigns.ts";
import { orderEmail } from "./emails.ts";
import { mollieApi } from "./mollie.ts";
import { confirmSubscription, requestSubscription } from "./newsletter.ts";
import { belongsTo, buildOrder, buildOrderUpdate, parseCustomer, parseLines, ValidationError } from "./orders.ts";
import { openPayments, paymentStore, withPayment, withPayments } from "./payment_store.ts";
import { isOnlineMethod, paymentService } from "./payments.ts";
import { releaseStock, reserveStock, StockError, updateActiveOrder } from "./stock.ts";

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

const orderKey = (id: string) => `order:${id}`;

// Enregistre l'annulation et remet le stock. Renvoie false si la commande était déjà annulée.
const cancelOrder = async (order: any): Promise<boolean> => {
  if (!(await updateActiveOrder(orderKey(order.id), { ...order, status: "cancelled" }))) return false;
  if (order.stockReserved) await releaseStock(order.items);
  return true;
};

// Vrais paiements. À remettre à true seulement à l'ouverture de la boutique.
const LIVE_PAYMENTS = false;

// Sans clé Mollie, ou avec une vraie clé trop tôt, le site prend les commandes sans paiement en ligne.
const mollieKey = Deno.env.get("MOLLIE_API_KEY")?.trim() ?? "";
const paymentsReady = mollieKey.startsWith("test_") || (LIVE_PAYMENTS && mollieKey.startsWith("live_"));
if (mollieKey && !paymentsReady) console.error("MOLLIE_API_KEY ignored: only a test_ key is accepted for now");

const payments = paymentService({
  api: mollieApi({ key: mollieKey, baseUrl: Deno.env.get("MOLLIE_URL") }),
  store: paymentStore,
  getOrder: (id) => kv.get(orderKey(id)),
  cancelOrder,
  onPaid: (order) => sendEmail(order.customerEmail, orderEmail("received", order)),
});

// Après le paiement, le client revient sur le site d'où il vient, où il est connecté.
const SITE_URLS = ["https://cedstudiolab.com", "https://www.cedstudiolab.com", "https://ferme-des-hirondelles.vercel.app", "http://localhost:3000"];
const siteUrl = (c: any) => SITE_URLS.find((url) => url === c.req.header("Origin")) ?? SITE_URLS[0];
const WEBHOOK_URL = `${Deno.env.get("SUPABASE_URL")}/functions/v1/make-server-eb0bde5e/payments/webhook`;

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
    const products = await reserveStock(lines);
    const online = paymentsReady && isOnlineMethod(customer.paymentMethod);
    const order = { ...buildOrder(customer, lines, products, caller.id), ...(online && { onlinePayment: true }) };
    try {
      await kv.set(orderKey(order.id), order);
    } catch (error) {
      await releaseStock(lines);
      throw error;
    }
    if (online) {
      // L'e-mail « commande reçue » part une fois l'acompte payé
      try {
        return c.json({ order, checkoutUrl: await payments.start(order, siteUrl(c), WEBHOOK_URL) }, 201);
      } catch (error) {
        console.error("Payment Start Error:", error);
        await cancelOrder(order);
        return c.json({ error: "payment_unavailable" }, 502);
      }
    }
    const emailSent = await sendEmail(order.customerEmail, orderEmail("received", order));
    return c.json({ order, emailSent }, 201);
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

    // Au cas où une notification de Mollie se serait perdue : le fermier voit l'état réel
    if (caller.isAdmin && paymentsReady) {
      const results = await Promise.allSettled((await openPayments(10)).map((row) => payments.sync(row)));
      for (const r of results) if (r.status === "rejected") console.error("Payment Sync Error:", r.reason);
    }
    const orders = await kv.getByPrefix("order:");
    return c.json({ orders: await withPayments(caller.isAdmin ? orders : orders.filter((o) => belongsTo(o, caller))) });
  } catch (error) {
    return serverError(c, "Orders Get Error:", error);
  }
});

// Une seule commande, au retour de la page de paiement. Relit le paiement chez Mollie s'il
// n'est pas terminé, sans attendre la notification.
app.get("/make-server-eb0bde5e/orders/:id", async (c) => {
  try {
    const caller = await getCaller(c);
    if (!caller) return c.json({ error: "Unauthorized" }, 401);

    const id = c.req.param("id");
    const order = await kv.get(orderKey(id));
    if (!order || !(caller.isAdmin || belongsTo(order, caller))) return c.json({ error: "Not found" }, 404);
    if (!order.onlinePayment) return c.json({ order });

    const row = await paymentStore.byOrder(id);
    if (row?.status !== "open") return c.json({ order: withPayment(order, row) });
    const synced = await payments.sync(row);
    return c.json({ order: withPayment(await kv.get(orderKey(id)), synced) });
  } catch (error) {
    return serverError(c, "Order Get Error:", error);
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
    const key = orderKey(c.req.param("id"));
    const existing = await kv.get(key);
    if (!existing) return c.json({ error: "Not found" }, 404);

    const order = { ...existing, ...update };
    const cancelling = order.status === "cancelled";
    const saved = cancelling ? await cancelOrder(order) : await updateActiveOrder(key, order);
    if (!saved) return c.json({ error: "Order is cancelled" }, 409);
    const payment = !order.onlinePayment ? null
      : cancelling ? await payments.settleCancelled(order.id) : await paymentStore.byOrder(order.id);

    // Le client est prévenu une seule fois que sa commande est prête, même si l'admin
    // revient en arrière puis la marque prête à nouveau.
    let emailSent: boolean | undefined; // absent si ce changement ne concerne pas le client
    if (!order.locale) {
      // Commande d'avant la mise en service des e-mails, passée pendant la construction
      // du site : son client ne doit rien recevoir.
    } else if (cancelling) {
      const refunded = payment?.refund_status && payment.refund_status !== "failed" ? Number(payment.amount) : 0;
      emailSent = await sendEmail(order.customerEmail, orderEmail("cancelled", order, refunded));
    } else if (update.isPrepared && !existing.readyEmailAt) {
      emailSent = await sendEmail(order.customerEmail, orderEmail("ready", order));
      if (emailSent) {
        order.readyEmailAt = new Date().toISOString();
        await updateActiveOrder(key, order).catch((error) => console.error("Ready Email Mark Error:", error));
      }
    }
    return c.json({ order: withPayment(order, payment), emailSent });
  } catch (error) {
    if (error instanceof ValidationError) return c.json({ error: error.message }, 400);
    return serverError(c, "Order Update Error:", error);
  }
});

// Un admin relance le remboursement d'une commande annulée. Sans effet s'il est déjà en route.
app.post("/make-server-eb0bde5e/orders/:id/refund", async (c) => {
  try {
    const caller = await getCaller(c);
    if (!caller) return c.json({ error: "Unauthorized" }, 401);
    if (!caller.isAdmin) return c.json({ error: "Forbidden" }, 403);

    const order = await kv.get(orderKey(c.req.param("id")));
    if (!order) return c.json({ error: "Not found" }, 404);
    if (order.status !== "cancelled") return c.json({ error: "Order is not cancelled" }, 409);
    return c.json({ order: withPayment(order, await payments.settleCancelled(order.id, { retryRefund: true })) });
  } catch (error) {
    return serverError(c, "Order Refund Error:", error);
  }
});

// Mollie prévient ici qu'un paiement ou un remboursement a changé. N'importe qui peut appeler
// cette adresse : seul le numéro est lu, et l'état est redemandé à Mollie. Un numéro inconnu
// reçoit la même réponse qu'un autre.
app.post("/make-server-eb0bde5e/payments/webhook", async (c) => {
  try {
    const { id } = await c.req.parseBody();
    const row = typeof id === "string" ? await paymentStore.byPayment(id) : null;
    if (row) await payments.sync(row);
    return c.text("OK");
  } catch (error) {
    return serverError(c, "Payment Webhook Error:", error); // Mollie réessaiera
  }
});

// Newsletter : ces deux routes sont publiques
app.post("/make-server-eb0bde5e/newsletter", async (c) => {
  try {
    if (!newsletterReady()) return c.json({ error: "signups_closed" }, 403);
    const sent = await requestSubscription(await c.req.json().catch(() => null));
    return sent ? c.json({ success: true }) : c.json({ error: "email_not_sent" }, 502);
  } catch (error) {
    if (error instanceof ValidationError) return c.json({ error: error.message }, 400);
    if (error instanceof Error && error.message === "newsletter_rate_limit") {
      return c.json({ error: "Too many requests" }, 429);
    }
    return serverError(c, "Newsletter Error:", error);
  }
});

app.post("/make-server-eb0bde5e/newsletter/confirm", async (c) => {
  try {
    const confirmed = await confirmSubscription(await c.req.json().catch(() => null));
    return confirmed ? c.json({ success: true }) : c.json({ error: "Not found" }, 404);
  } catch (error) {
    return serverError(c, "Newsletter Confirm Error:", error);
  }
});

// Newsletter du mois, pour un admin : aperçu, ou brouillons dans Brevo
app.post("/make-server-eb0bde5e/newsletter/monthly", async (c) => {
  try {
    const caller = await getCaller(c);
    if (!caller) return c.json({ error: "Unauthorized" }, 401);
    if (!caller.isAdmin) return c.json({ error: "Forbidden" }, 403);

    const input = await c.req.json().catch(() => null);
    const ids = parseProductIds(input);
    const { data, error } = await supabase.from("products").select("*").in("id", ids).eq("on_sale", true);
    if (error) throw new Error(error.message);
    if (data.length !== ids.length) return c.json({ error: "Product not on sale" }, 409);
    const products = ids.map((id) => data.find((product: any) => product.id === id));

    const campaigns = (["fr", "nl", "en"] as const).map((locale) => ({ locale, ...monthlyCampaign(products, locale) }));
    if (input.preview !== false) return c.json({ campaigns });

    if (!newsletterReady()) return c.json({ error: "brevo_not_ready" }, 503);
    for (const { locale, ...campaign } of campaigns) {
      await createCampaignDraft(locale, `${campaign.subject} (${locale.toUpperCase()})`, campaign);
    }
    return c.json({ success: true });
  } catch (error) {
    if (error instanceof ValidationError) return c.json({ error: error.message }, 400);
    return serverError(c, "Monthly Newsletter Error:", error);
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
