// Validation des commandes reçues du site. Tout ce qui vient du navigateur est
// considéré comme non fiable : seuls les champs listés ici sont conservés.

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

const buildItem = (item: any) => ({
  id: text(item?.id, "item id", 50),
  name: text(item?.name, "item name", 200),
  description: text(item?.description ?? "", "item description", 2000, false),
  price: amount(item?.price, "item price", 10000),
  unit: text(item?.unit, "item unit", 50),
  category: text(item?.category, "item category", 50),
  image: text(item?.image ?? "", "item image", 1000, false),
  quantity: amount(item?.quantity, "item quantity", 1000),
});

export const buildOrder = (input: any, userId: string) => {
  if (!Array.isArray(input?.items) || input.items.length === 0 || input.items.length > MAX_ITEMS) {
    throw new ValidationError("Invalid items");
  }
  const items = input.items.map(buildItem);

  // Les prix unitaires viennent encore du navigateur : le catalogue n'est pas en
  // base. À remplacer par les prix de la base avant de brancher le paiement.
  const total = toCents(items.reduce((sum: number, i: any) => sum + i.price * i.quantity, 0));
  const deposit = Math.min(total, Math.ceil(total / 50) * 10);

  return {
    id: `CMD-${crypto.randomUUID().replaceAll("-", "").slice(0, 12).toUpperCase()}`,
    userId,
    customerName: text(input.customerName, "customerName", 200),
    customerEmail: text(input.customerEmail, "customerEmail", 254),
    customerPhone: text(input.customerPhone, "customerPhone", 50),
    items,
    total,
    deposit,
    remainingBalance: toCents(total - deposit),
    status: "pending",
    isPrepared: false,
    pickupDate: oneOf(input.pickupDate, PICKUP_DAYS, "pickupDate"),
    paymentMethod: oneOf(input.paymentMethod, PAYMENT_METHODS, "paymentMethod"),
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
