import { pickupDate } from '@/lib/pickup'
import { callServer } from '@/lib/server'

export interface OrderItem {
  id: string
  name: string
  price: number
  unit: string
  quantity: number
}

export interface Order {
  id: string
  customerName: string
  customerEmail: string
  customerPhone?: string
  items: OrderItem[]
  total: number
  deposit?: number // absent sur les anciennes commandes
  remainingBalance?: number
  status: 'pending' | 'confirmed' | 'picked_up' | 'cancelled'
  isPrepared?: boolean
  pickupDate: string
  createdAt: string
  locale?: 'fr' | 'nl' | 'en' // absent sur les commandes d'avant les e-mails : leur client n'est pas prévenu
}

export type OrderUpdate = Partial<Pick<Order, 'status' | 'isPrepared'>>
export type Step = 'todo' | 'ready' | 'done' | 'cancelled'

export const orderStep = (order: Order): Step =>
  order.status === 'cancelled' ? 'cancelled'
  : order.status === 'picked_up' ? 'done'
  : order.isPrepared ? 'ready'
  : 'todo'

export const STEP_LABELS: Record<Step, string> = {
  todo: 'À préparer',
  ready: 'Prête',
  done: 'Remise au client',
  cancelled: 'Annulée',
}

export async function fetchOrders(): Promise<Order[]> {
  return (await callServer('/orders')).orders
}

export async function updateOrder(id: string, update: OrderUpdate): Promise<{ order: Order; emailSent?: boolean }> {
  return callServer(`/orders/${encodeURIComponent(id)}`, { method: 'PATCH', body: update })
}

export function groupByPickup(orders: Order[]): Map<string, Order[]> {
  const groups = new Map<string, Order[]>()
  for (const order of orders) {
    const date = pickupDate(order)
    groups.set(date, [...(groups.get(date) ?? []), order])
  }
  return new Map([...groups].sort(([a], [b]) => a.localeCompare(b)))
}

// Quantité totale de chaque produit pour les commandes encore à préparer
export function preparationList(orders: Order[]) {
  const totals = new Map<string, { name: string; unit: string; quantity: number }>()
  for (const order of orders) {
    if (orderStep(order) !== 'todo') continue
    for (const { id, name, unit, quantity } of order.items) {
      const key = `${id}|${name}|${unit}`
      totals.set(key, { name, unit, quantity: (totals.get(key)?.quantity ?? 0) + quantity })
    }
  }
  return [...totals.values()].sort((a, b) => a.name.localeCompare(b.name, 'fr'))
}
