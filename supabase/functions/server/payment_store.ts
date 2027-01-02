import { supabase } from "./client.ts";
import type { PaymentRow, PaymentStore } from "./payments.ts";

const table = () => supabase.from("order_payments");
const COLUMNS = "order_id, payment_id, test_mode, amount, status, refund_status";

const check = <T>({ data, error }: { data: T; error: { message: string } | null }): T => {
  if (error) throw new Error(error.message);
  return data;
};

const now = () => new Date().toISOString();

export const paymentStore: PaymentStore = {
  insert: async (row) => void check(await table().insert(row)),
  byOrder: async (orderId) => check(await table().select(COLUMNS).eq("order_id", orderId).maybeSingle()),
  byPayment: async (paymentId) => check(await table().select(COLUMNS).eq("payment_id", paymentId).maybeSingle()),
  save: async (orderId, update) =>
    void check(await table().update({ ...update, updated_at: now() }).eq("order_id", orderId)),
  markPaid: async (orderId) =>
    (check(await table().update({ status: "paid", updated_at: now() })
      .eq("order_id", orderId).neq("status", "paid").select("order_id")) ?? []).length > 0,
};

// Les paiements que Mollie n'a pas encore déclarés terminés, les plus récents d'abord
export const openPayments = async (limit: number): Promise<PaymentRow[]> =>
  check(await table().select(COLUMNS).eq("status", "open").order("created_at", { ascending: false }).limit(limit)) ?? [];

// Ce que les deux sites reçoivent, dans order.payment
const toPublic = (row: PaymentRow) => ({
  status: row.status,
  amount: Number(row.amount),
  test: row.test_mode,
  refund: row.refund_status,
});

export const withPayment = (order: any, row: PaymentRow | null | undefined) =>
  row ? { ...order, payment: toPublic(row) } : order;

export const withPayments = async (orders: any[]): Promise<any[]> => {
  if (!orders.some((order) => order.onlinePayment)) return orders;
  const rows: PaymentRow[] = check(await table().select(COLUMNS).order("created_at", { ascending: false })) ?? [];
  const byOrder = new Map(rows.map((row) => [row.order_id, row]));
  return orders.map((order) => withPayment(order, byOrder.get(order.id)));
};
