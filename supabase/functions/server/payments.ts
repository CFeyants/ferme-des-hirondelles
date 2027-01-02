// Acompte payé en ligne : suivi du paiement et remboursement après une annulation.
// Mollie fait foi. Chaque passage relit le paiement chez Mollie, puis met le site d'accord avec
// lui : un passage en double, en retard ou interrompu ne rembourse donc pas deux fois.
import type { MollieApi, MolliePayment, MollieRefund } from "./mollie.ts";

export type PaymentStatus = "open" | "paid" | "failed";
export type RefundStatus = "waiting" | "requested" | "done" | "failed";

export interface PaymentRow {
  order_id: string;
  payment_id: string;
  test_mode: boolean;
  amount: number;
  status: PaymentStatus;
  refund_status: RefundStatus | null;
}

export interface PaymentStore {
  insert(row: PaymentRow): Promise<void>;
  byOrder(orderId: string): Promise<PaymentRow | null>;
  byPayment(paymentId: string): Promise<PaymentRow | null>;
  save(orderId: string, update: Partial<Pick<PaymentRow, "status" | "refund_status">>): Promise<void>;
  // true pour un seul appel, même si plusieurs arrivent en même temps
  markPaid(orderId: string): Promise<boolean>;
}

interface Options {
  api: MollieApi;
  store: PaymentStore;
  getOrder(orderId: string): Promise<any>;
  cancelOrder(order: any): Promise<unknown>; // remet aussi le stock ; sans effet si déjà annulée
  onPaid(order: any): Promise<unknown>; // appelée une seule fois par commande
}

const METHODS: Record<string, string[]> = { card: ["bancontact", "creditcard"], wero: ["wero"] };
const LOCALES: Record<string, string> = { fr: "fr_BE", nl: "nl_BE", en: "en_GB" };

// Le virement se fait hors du site : il n'a ni paiement ni remboursement en ligne
export const isOnlineMethod = (method: string) => method in METHODS;

const cents = (amount: { value: string }) => Math.round(Number(amount.value) * 100);

const statusOf = ({ status }: MolliePayment): PaymentStatus =>
  status === "paid" ? "paid" : ["failed", "canceled", "expired"].includes(status) ? "failed" : "open";

const isActive = ({ status }: MollieRefund) => status !== "failed" && status !== "canceled";

const refundStatusOf = (refunds: MollieRefund[]): RefundStatus | null => {
  const active = refunds.filter(isActive);
  if (active.length === 0) return refunds.length > 0 ? "failed" : null;
  if (active.some(({ status }) => status === "queued")) return "waiting";
  return active.every(({ status }) => status === "refunded") ? "done" : "requested";
};

export const paymentService = ({ api, store, getOrder, cancelOrder, onPaid }: Options) => {
  // Crée le paiement de l'acompte et renvoie l'adresse de la page Mollie.
  const start = async (order: any, siteUrl: string, webhookUrl: string): Promise<string> => {
    const payment = await api.create({
      orderId: order.id,
      amount: order.deposit,
      method: METHODS[order.paymentMethod],
      locale: LOCALES[order.locale] ?? LOCALES.fr,
      redirectUrl: `${siteUrl}/confirmation?order=${order.id}`,
      webhookUrl,
    });
    const checkoutUrl = payment._links.checkout?.href;
    if (!checkoutUrl) throw new Error(`Mollie payment ${payment.id} has no checkout link`);
    await store.insert({
      order_id: order.id,
      payment_id: payment.id,
      test_mode: payment.mode === "test",
      amount: order.deposit,
      status: "open",
      refund_status: null,
    });
    return checkoutUrl;
  };

  // Rembourse ce qui ne l'est pas encore. Après un refus de la banque, seul un admin relance.
  const refundRemaining = async (row: PaymentRow, payment: MolliePayment, retry: boolean) => {
    const refunds = payment._embedded?.refunds ?? [];
    const remaining = cents(payment.amount) - refunds.filter(isActive).reduce((sum, r) => sum + cents(r.amount), 0);
    if (remaining <= 0 || (!retry && refunds.some((r) => !isActive(r)))) return refundStatusOf(refunds);
    try {
      const key = `refund-${row.payment_id}-${refunds.length}`;
      return refundStatusOf([...refunds.filter(isActive), await api.refund(row.payment_id, remaining / 100, row.order_id, key)]);
    } catch (error) {
      // On ignore peut-être si la demande est arrivée : le prochain passage le verra chez Mollie
      console.error("Refund Error:", error);
      return "failed";
    }
  };

  const sync = async (row: PaymentRow, { retryRefund = false } = {}): Promise<PaymentRow> => {
    const payment = await api.get(row.payment_id);
    const status = statusOf(payment);
    const justPaid = status === "paid" && await store.markPaid(row.order_id);

    // À lire après le paiement : une annulation faite entre-temps est ainsi toujours vue
    const order = await getOrder(row.order_id);
    const cancelled = order?.status === "cancelled";
    let refundStatus = refundStatusOf(payment._embedded?.refunds ?? []);

    if (status === "failed" && order && !cancelled) await cancelOrder(order);
    if (status === "open" && cancelled && payment.isCancelable) {
      await api.cancel(row.payment_id).catch((error) => console.error("Payment Cancel Error:", error));
    }
    if (status === "paid" && cancelled) refundStatus = await refundRemaining(row, payment, retryRefund);

    // Rien à noter tant que le paiement est ouvert : un passage plus lent que les autres
    // effacerait sinon un état plus récent
    if (status !== "open") await store.save(row.order_id, { status, ...(refundStatus && { refund_status: refundStatus }) });
    if (justPaid && order && !cancelled) await onPaid(order);
    return { ...row, status, refund_status: refundStatus };
  };

  // À appeler une fois la commande annulée. Une panne de Mollie ne bloque pas l'annulation :
  // l'admin voit que le remboursement est à refaire.
  const settleCancelled = async (orderId: string, options?: { retryRefund: boolean }): Promise<PaymentRow | null> => {
    const row = await store.byOrder(orderId);
    if (!row) return null;
    try {
      return await sync(row, options);
    } catch (error) {
      console.error("Payment Sync Error:", error);
      if (row.status !== "paid") return row; // Mollie préviendra si le paiement aboutit
      await store.save(orderId, { refund_status: "failed" });
      return { ...row, refund_status: "failed" };
    }
  };

  return { start, sync, settleCancelled };
};
