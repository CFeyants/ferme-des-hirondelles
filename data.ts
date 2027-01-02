import { getDay } from "date-fns";

export type Category = "viande" | "legumes";

export interface Product {
  id: string;
  name: string;
  description: string;
  price: number;
  unit: string; // e.g., "kg", "pièce"
  category: Category;
  image: string;
  inStock: boolean;
  stockQuantity: number;
  // Vides tant que la traduction n'est pas faite : le site affiche alors le français
  translations: Record<"nl" | "en", { name: string; description: string }>;
}

export interface CartItem extends Product {
  quantity: number;
}

// Une commande garde une copie des produits au moment de l'achat
export type OrderItem = Omit<CartItem, "inStock" | "stockQuantity" | "translations">;

export interface Order {
  id: string;
  userId?: string; // absent sur les anciennes commandes
  customerName: string;
  customerEmail: string;
  customerPhone?: string;
  items: OrderItem[];
  total: number;
  deposit?: number;
  remainingBalance?: number;
  status: "pending" | "confirmed" | "picked_up" | "cancelled";
  pickupDate: string; // "vendredi" or "samedi"
  paymentMethod: "card" | "transfer" | "wero";
  createdAt: string;
  isPrepared?: boolean;
  emailSent?: boolean; // seulement juste après la commande
  onlinePayment?: boolean; // l'acompte se paie en ligne
  payment?: {
    status: "open" | "paid" | "failed";
    amount: number;
    refund: "waiting" | "requested" | "done" | "failed" | null;
  };
}

// Helper to check if shop is open
// Open until Thursday 23:59
export const isShopOpen = (): { isOpen: boolean; status: 'open' | 'closed' } => {
  const now = new Date();
  const currentDay = getDay(now); // 0 = Sunday, ..., 4 = Thursday, 5 = Friday, 6 = Saturday

  // Orders open Sunday → Thursday 23:59. Closed Friday & Saturday (pickup days).
  if (currentDay === 5 || currentDay === 6) {
    return { isOpen: false, status: 'closed' };
  }
  return { isOpen: true, status: 'open' };
};
