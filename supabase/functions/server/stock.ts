import { createClient } from "jsr:@supabase/supabase-js@2.49.8";
import type { OrderLine } from "./orders.ts";

const client = () => createClient(
  Deno.env.get("SUPABASE_URL") || "",
  Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "",
);

export class StockError extends Error {
  constructor(readonly productId: string) {
    super(`Insufficient stock for ${productId}`);
  }
}

export class OrderCancelledError extends Error {}

// Appelle une fonction de la base (supabase/migrations/till_stock.sql).
export const rpc = async (name: string, args: Record<string, unknown> = {}): Promise<any> => {
  const { data, error } = await client().rpc(name, args);
  if (error) throw new Error(error.message);
  return data;
};

// Les produits commandés, tels qu'ils sont en base : le prix ne vient jamais du navigateur.
export const fetchProducts = async (lines: OrderLine[]): Promise<any[]> => {
  const { data, error } = await client().from("products").select().in("id", lines.map(({ id }) => id));
  if (error) throw new Error(error.message);
  const missing = lines.find(({ id }) => !data.some((product) => product.id === id));
  if (missing) throw new StockError(missing.id);
  return data;
};

// Enregistre la commande et réserve ses produits, tout ou rien.
export const createOrder = async (order: any): Promise<void> => {
  try {
    await rpc("create_order", { p_order: order });
  } catch (error) {
    const [, productId] = (error as Error).message.match(/^insufficient_stock:(.*)$/) ?? [];
    throw productId === undefined ? error : new StockError(productId);
  }
};

// Modifie la commande et son stock ensemble. Renvoie null si elle n'existe pas.
export const updateOrder = async (id: string, update: Record<string, unknown>): Promise<any> => {
  try {
    return await rpc("update_order", { p_order_id: id, p_update: update });
  } catch (error) {
    throw (error as Error).message === "order_cancelled" ? new OrderCancelledError() : error;
  }
};
