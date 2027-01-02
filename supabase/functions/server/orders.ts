// Validation des commandes reçues du site. Tout ce qui vient du navigateur est
// considéré comme non fiable : seuls les champs listés ici sont conservés.

import { toLocale } from "./emails.ts";

const PICKUP_DAYS = ["vendredi", "samedi"];
const PAYMENT_METHODS = ["card", "transfer", "wero"];
const ORDER_STATUSES = ["pending", "confirmed", "picked_up", "cancelled"];
const MAX_ITEMS = 100;

export class ValidationError extends Error {}

const text = (value: unknown, field: string, max: number, required = true): string => {
  const result = typeof value === "string" ? value.trim() : "";
  if ((required && !result) || result.length > max) throw new ValidationError(`Invalid ${field}`);
  return result;
};

const oneOf = (value: unknown, allowed: string[], field: string): string => {
  if (typeof value !== "string" || !allowed.includes(value)) throw new ValidationError(`Invalid ${field}`);
  return value;
};

const amount = (value: unknown, field: string, max: number): number => {
  if (typeof value !== "number" || !Number.isFinite(value) || value <= 0 || value > max) {
    throw new ValidationError(`Invalid ${field}`);
  }
  return value;
};

const toCents = (value: number) => Math.round(value * 100) / 100;

export interface OrderLine {
  id: string;
  quantity: number;
}

// Du panier, seuls l'identifiant et la quantité comptent : le nom, le prix et
// l'unité viennent de la base. Un produit présent deux fois donne une seule ligne.
export const parseLines = (input: any): OrderLine[] => {
  if (!Array.isArray(input?.items) || input.items.length === 0 || input.items.length > MAX_ITEMS) {
    throw new ValidationError("Invalid items");
  }
  const quantities = new Map<string, number>();
  for (const item of input.items) {
    const id = text(item?.id, "item id", 50);
    const quantity = amount(item?.quantity, "item quantity", 1000);
    quantities.set(id, Math.round(((quantities.get(id) ?? 0) + quantity) * 1000) / 1000);
  }
  return [...quantities].map(([id, quantity]) => ({ id, quantity }));
};

export const parseCustomer = (input: any) => ({
  customerName: text(input?.customerName, "customerName", 200),
  customerEmail: text(input?.customerEmail, "customerEmail", 254),
  customerPhone: text(input?.customerPhone, "customerPhone", 50),
  pickupDate: oneOf(input?.pickupDate, PICKUP_DAYS, "pickupDate"),
  paymentMethod: oneOf(input?.paymentMethod, PAYMENT_METHODS, "paymentMethod"),
  locale: toLocale(input?.locale), // langue des e-mails
});

export const buildOrder = (
  customer: ReturnType<typeof parseCustomer>,
  lines: OrderLine[],
  products: any[],
  userId: string,
) => {
  const items = lines.map(({ id, quantity }) => {
    const product = products.find((p) => p.id === id);
    const { name, description, price, unit, category, image } = product;
    const item = { id, name, description, price: Number(price), unit, category, image, quantity };
    // Nom traduit pour les e-mails ; le fermier continue à voir le nom français
    const localName = customer.locale === "fr" ? "" : product[`name_${customer.locale}`];
    return localName ? { ...item, localName } : item;
  });
  const total = toCents(items.reduce((sum, i) => sum + i.price * i.quantity, 0));
  const deposit = Math.min(total, Math.ceil(total / 50) * 10);

  return {
    ...customer,
    id: `CMD-${crypto.randomUUID().replaceAll("-", "").slice(0, 12).toUpperCase()}`,
    userId,
    items,
    total,
    deposit,
    remainingBalance: toCents(total - deposit),
    status: "pending",
    isPrepared: false,
    stockReserved: true, // absent sur les anciennes commandes, qui n'ont pas touché au stock
    createdAt: new Date().toISOString(),
  };
};

export const buildOrderUpdate = (input: any) => {
  const update: { status?: string; isPrepared?: boolean } = {};
  if (input?.status !== undefined) update.status = oneOf(input.status, ORDER_STATUSES, "status");
  if (input?.isPrepared !== undefined) {
    if (typeof input.isPrepared !== "boolean") throw new ValidationError("Invalid isPrepared");
    update.isPrepared = input.isPrepared;
  }
  if (Object.keys(update).length === 0) throw new ValidationError("Nothing to update");
  return update;
};

// Les anciennes commandes n'ont pas de userId : on les rattache par e-mail confirmé.
export const belongsTo = (order: any, user: { id: string; email: string }) =>
  order?.userId
    ? order.userId === user.id
    : typeof order?.customerEmail === "string" && order.customerEmail.toLowerCase() === user.email;
