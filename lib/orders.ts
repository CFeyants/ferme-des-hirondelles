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

export class PaymentUnavailableError extends Error {}

// Le serveur identifie l'appelant par sa session, jamais par la clé publique du site
async function request(init: { method?: string; body?: unknown; path?: string } = {}) {
  const { data: { session } } = await createClient().auth.getSession()
  if (!session) throw new Error('Not signed in')

  const response = await fetch(`${ORDERS_URL}${init.path ?? ''}`, {
    method: init.method ?? 'GET',
    headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${session.access_token}` },
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
  })
  if (response.status === 409) {
    const { productId } = await response.json()
    throw new InsufficientStockError(productId)
  }
  if (response.status === 429) throw new TooManyOrdersError()
  if (response.status === 502) throw new PaymentUnavailableError()
  if (!response.ok) throw new Error(`Orders request failed (${response.status})`)
  return response.json()
}

export async function fetchOrders(): Promise<Order[]> {
  return (await request()).orders ?? []
}

// Avec l'état de l'acompte, redemandé à Mollie s'il n'est pas encore payé
export async function fetchOrder(id: string): Promise<Order> {
  return (await request({ path: `/${encodeURIComponent(id)}` })).order
}

// checkoutUrl : page de paiement où envoyer le client, absente si l'acompte ne se paie pas en ligne
export async function createOrder(order: NewOrder): Promise<{ order: Order; checkoutUrl?: string }> {
  const { order: saved, emailSent, checkoutUrl } = await request({ method: 'POST', body: order })
  return { order: { ...saved, emailSent: emailSent === true }, checkoutUrl }
}
