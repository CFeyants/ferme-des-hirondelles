import { pickupDate } from '@/lib/pickup'
import { supabase, SUPABASE_URL } from '@/lib/supabase'

const ORDERS_URL = `${SUPABASE_URL}/functions/v1/make-server-eb0bde5e/orders`

export interface OrderItem {
  id: string
  name: string
  price: number
  unit: string
  quantity: number
}

export interface Payment {
  status: 'open' | 'paid' | 'failed'
  amount: number
  test: boolean // paiement d'essai, sans argent réel
  refund: 'waiting' | 'requested' | 'done' | 'failed' | null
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
  onlinePayment?: boolean // l'acompte doit être payé en ligne avant la préparation
  payment?: Payment
}

export type OrderUpdate = Partial<Pick<Order, 'status' | 'isPrepared'>>
export type Step = 'awaiting' | 'todo' | 'ready' | 'done' | 'cancelled'

export const orderStep = (order: Order): Step =>
  order.status === 'cancelled' ? 'cancelled'
  : order.status === 'picked_up' ? 'done'
  : order.onlinePayment && order.payment?.status !== 'paid' ? 'awaiting'
  : order.isPrepared ? 'ready'
  : 'todo'

export const STEP_LABELS: Record<Step, string> = {
  awaiting: 'Paiement en cours',
  todo: 'À préparer',
  ready: 'Prête',
  done: 'Remise au client',
  cancelled: 'Annulée',
}

// Une commande annulée dont l'acompte payé n'est pas encore en route vers le client
export const needsRefund = ({ status, payment }: Order) =>
  status === 'cancelled' && payment?.status === 'paid' && (!payment.refund || payment.refund === 'failed')

const euros = (value: number) => value.toLocaleString('fr-BE', { style: 'currency', currency: 'EUR' })

// Ce que le fermier doit savoir de l'acompte, ou rien
export function depositText(order: Order): string {
  const { deposit, payment } = order
  if (!deposit) return ''
  const cancelled = order.status === 'cancelled'
  const balance = `solde ${euros(order.remainingBalance ?? 0)}`
  if (!order.onlinePayment) {
    return cancelled ? `Acompte à rembourser vous-même s’il a été versé : ${euros(deposit)}` : `Acompte à vérifier ${euros(deposit)}, ${balance}`
  }
  const test = payment?.test ? ' (essai)' : ''
  if (payment?.status !== 'paid') {
    return cancelled ? 'Acompte non payé' : `Acompte pas encore payé ${euros(deposit)}${test}`
  }
  const amount = euros(payment.amount)
  if (!cancelled) return `Acompte payé en ligne ${amount}${test}, ${balance}`
  switch (payment.refund) {
    case 'done': return `Acompte remboursé ${amount}${test}`
    case 'requested': return `Remboursement en route ${amount}${test}`
    case 'waiting': return `Remboursement en attente ${amount}${test} : le solde du compte Mollie est insuffisant`
    default: return `Remboursement non effectué ${amount}${test}`
  }
}

async function request(path: string, init?: { method: string; body?: unknown }) {
  const { data: { session } } = await supabase.auth.getSession()
  const response = await fetch(`${ORDERS_URL}${path}`, {
    method: init?.method,
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session?.access_token}` },
    body: init?.body === undefined ? undefined : JSON.stringify(init.body),
  })
  if (!response.ok) throw new Error(`Orders request failed (${response.status})`)
  return response.json()
}

export async function fetchOrders(): Promise<Order[]> {
  return (await request('')).orders
}

export async function updateOrder(id: string, update: OrderUpdate): Promise<{ order: Order; emailSent?: boolean }> {
  return request(`/${encodeURIComponent(id)}`, { method: 'PATCH', body: update })
}

export async function retryRefund(id: string): Promise<Order> {
  return (await request(`/${encodeURIComponent(id)}/refund`, { method: 'POST' })).order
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
