// Dialogue avec la caisse Loyverse. Les règles de stock sont dans la base
// (supabase/migrations/till_stock.sql) ; ici, on ne fait que lire et écrire dans la caisse.
//
// Loyverse n'accepte qu'un nouveau total (« il en reste 8 »), jamais une variation
// (« retire 2 »). Chaque écriture relit donc le stock juste avant, puis cherche une vente
// faite en caisse au même instant, que le nouveau total aurait effacée.

const TIMEOUT_MS = 10_000;
const PAGE_SIZE = 250;
const MAX_WRITES_PER_RUN = 40; // la caisse accepte 300 appels par 5 minutes, une écriture en prend 3
const CLOCK_MARGIN_MS = 5_000;

export interface TillLevel {
  variant_id: string;
  store_id: string;
  in_stock: number;
  updated_at: string;
}

interface Movement {
  id: number;
  change: number;
  stock_before: number | null;
  stock_after: number | null;
  variant_id: string;
  store_id: string;
  max_change: number;
}

export interface TillOptions {
  token: string;
  baseUrl?: string;
  timeoutMs?: number;
}

type Rpc = (name: string, args?: Record<string, unknown>) => Promise<any>;

// Réponse claire de refus : la caisse n'a rien modifié.
class RefusedError extends Error {}

const round = (value: number) => Math.round(value * 1000) / 1000;

export const tillApi = ({ token, baseUrl = "https://api.loyverse.com/v1.0", timeoutMs = TIMEOUT_MS }: TillOptions) => {
  const request = async (path: string, body?: unknown) => {
    const response = await fetch(`${baseUrl}${path}`, {
      method: body ? "POST" : "GET",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!response.ok) {
      await response.body?.cancel();
      const message = `Loyverse ${path.split("?")[0]}: ${response.status}`;
      throw response.status < 500 ? new RefusedError(message) : new Error(message);
    }
    return response.json();
  };

  const list = async (path: string, field: string, params: Record<string, string>): Promise<any[]> => {
    const results = [];
    let cursor: string | undefined;
    do {
      const query = new URLSearchParams({ ...params, limit: String(PAGE_SIZE), ...(cursor && { cursor }) });
      const page = await request(`${path}?${query}`);
      results.push(...page[field]);
      cursor = page.cursor;
    } while (cursor);
    return results;
  };

  return {
    levels: (): Promise<TillLevel[]> => list("/inventory", "inventory_levels", {}),

    async level(variantId: string, storeId: string): Promise<TillLevel> {
      const levels = await list("/inventory", "inventory_levels", { variant_ids: variantId, store_ids: storeId });
      const level = levels.find((l) => l.variant_id === variantId && l.store_id === storeId);
      if (!level) throw new Error(`Loyverse: no stock for variant ${variantId}`);
      return level;
    },

    async setLevel(variantId: string, storeId: string, stock: number): Promise<void> {
      await request("/inventory", {
        inventory_levels: [{ variant_id: variantId, store_id: storeId, stock_after: stock }],
      });
    },

    async soldSince(variantId: string, storeId: string, since: number): Promise<boolean> {
      const receipts = await list("/receipts", "receipts", {
        store_id: storeId,
        created_at_min: new Date(since).toISOString(),
      });
      return receipts.some((r) => r.line_items.some((line: any) => line.variant_id === variantId));
    },
  };
};

type TillApi = ReturnType<typeof tillApi>;

const sendMovement = async (rpc: Rpc, api: TillApi, m: Movement) => {
  const finish = (status: string, alert?: string, updatedAt?: string) =>
    rpc("finish_till_movement", { p_id: m.id, p_status: status, p_alert: alert, p_updated_at: updatedAt });

  const readAt = Date.now();
  let level: TillLevel;
  try {
    level = await api.level(m.variant_id, m.store_id);
  } catch (error) {
    // Reprise d'un envoi interrompu : on garde les chiffres notés et on réessaiera
    if (m.stock_after === null) await finish("pending");
    throw error;
  }

  // Envoi interrompu la fois précédente : la caisse dit elle-même s'il est arrivé
  if (m.stock_after !== null) {
    if (level.in_stock === m.stock_after) return finish("sent", undefined, level.updated_at);
    if (level.in_stock !== m.stock_before) {
      return finish("review", `Envoi interrompu : la caisse indique ${level.in_stock}, ${m.stock_after} attendu.`);
    }
  }

  const before = level.in_stock;
  const after = round(before + m.change);
  if (after < 0) {
    return finish("review", `La caisse indique ${before}, impossible de retirer ${-m.change}.`);
  }
  if (Math.abs(m.change) > m.max_change) {
    return finish("review", `Quantité inhabituelle : ${m.change}.`);
  }
  if (!(await rpc("plan_till_movement", { p_id: m.id, p_before: before, p_after: after }))) {
    return finish("pending");
  }

  try {
    await api.setLevel(m.variant_id, m.store_id, after);
  } catch (error) {
    if (error instanceof RefusedError) await finish("pending");
    // Sinon, on ignore si l'envoi est arrivé : il reste « sending » et sera vérifié plus tard
    throw error;
  }

  const written = await api.level(m.variant_id, m.store_id);
  const sold = await api.soldSince(m.variant_id, m.store_id, readAt - CLOCK_MARGIN_MS);
  const alert = sold || written.in_stock !== after
    ? `Vente en caisse au même moment : ${before} avant, ${after} écrit, ${written.in_stock} relu. Compter le stock réel.`
    : undefined;
  await finish("sent", alert, written.updated_at);
};

// Met le miroir à jour, puis envoie les modifications en attente. Sans danger si deux
// passages se croisent : la base ne donne chaque modification qu'une fois.
export const syncTill = async (rpc: Rpc, api: TillApi): Promise<{ sent: number }> => {
  let sent = 0;
  try {
    await rpc("record_till_levels", { p_levels: await api.levels() });
    while (sent < MAX_WRITES_PER_RUN) {
      const [movement] = await rpc("claim_till_movement");
      if (!movement) break;
      await sendMovement(rpc, api, movement);
      sent++;
    }
  } catch (error) {
    await rpc("note_till_sync", { p_error: (error as Error).message });
    throw error;
  }
  await rpc("note_till_sync", { p_error: null });
  return { sent };
};
