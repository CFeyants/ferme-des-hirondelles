import { CartItem, Order } from '@/data'
import { Locale } from '@/lib/i18n/translations'
import { createClient } from '@/lib/supabase/client'

const ORDERS_URL = `${process.env.NEXT_PUBLIC_SUPABASE_URL}/functions/v1/make-server-eb0bde5e/orders`

export interface NewOrder {
  customerName: string
  customerEmail: string
  customerPhone: string
  items: CartItem[]
  pickupDate: string
  paymentMethod: Order['paymentMethod']
  locale: Locale
}

export class InsufficientStockError extends Error {
  constructor(readonly productId: string) {
    super(`Insufficient stock for ${productId}`)
  }
}

export class TooManyOrdersError extends Error {}

// Le serveur identifie l'appelant par sa session, jamais par la clé publique du site
async function request(init: { method?: string; body?: unknown } = {}) {
  const { data: { session } } = await createClient().auth.getSession()
  if (!session) throw new Error('Not signed in')

  const response = await fetch(ORDERS_URL, {
    method: init.method ?? 'GET',
    headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${session.access_token}` },
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
  })
  if (response.status === 409) {
    const { productId } = await response.json()
    throw new InsufficientStockError(productId)
  }
  if (response.status === 429) throw new TooManyOrdersError()
  if (!response.ok) throw new Error(`Orders request failed (${response.status})`)
  return response.json()
}

export async function fetchOrders(): Promise<Order[]> {
  return (await request()).orders ?? []
}

export async function createOrder(order: NewOrder): Promise<Order> {
  const { order: saved, emailSent } = await request({ method: 'POST', body: order })
  return { ...saved, emailSent: emailSent === true }
}
