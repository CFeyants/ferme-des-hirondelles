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

const toItems = (lines: OrderLine[]) => lines.map(({ id, quantity }) => ({ id, quantity }));

// Retire les quantités du stock, toutes ou aucune, et renvoie les produits de la base.
export const reserveStock = async (lines: OrderLine[]): Promise<any[]> => {
  const { data, error } = await client().rpc("reserve_stock", { p_items: toItems(lines) });
  if (error) {
    const [, productId] = error.message.match(/^insufficient_stock:(.*)$/) ?? [];
    if (productId !== undefined) throw new StockError(productId);
    throw new Error(error.message);
  }
  return data;
};

export const releaseStock = async (lines: OrderLine[]): Promise<void> => {
  const { error } = await client().rpc("release_stock", { p_items: toItems(lines) });
  if (error) throw new Error(error.message);
};

// Enregistre une commande, sauf si elle est déjà annulée. La condition est vérifiée
// par la base : deux annulations simultanées ne remettent pas le stock deux fois.
export const updateActiveOrder = async (key: string, order: any): Promise<boolean> => {
  const { data, error } = await client()
    .from("kv_store_eb0bde5e")
    .update({ value: order })
    .eq("key", key)
    .neq("value->>status", "cancelled")
    .select("key");
  if (error) throw new Error(error.message);
  return data.length > 0;
};
