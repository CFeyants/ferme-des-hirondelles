import type { Order } from './orders.ts'
import { addDays, pickupDate } from './pickup.ts'

export const PERIODS = {
  '4w': { label: '4 semaines', previous: 'aux 4 semaines précédentes', unit: 'week', count: 4 },
  '12w': { label: '12 semaines', previous: 'aux 12 semaines précédentes', unit: 'week', count: 12 },
  '12m': { label: '12 mois', previous: 'aux 12 mois précédents', unit: 'month', count: 12 },
} as const

export type Period = keyof typeof PERIODS
type Unit = (typeof PERIODS)[Period]['unit']

export interface ProductSales {
  id: string
  name: string
  unit: string
  quantity: number
  total: number
  previousTotal: number
}

// Un week-end de retrait compte comme une semaine, désignée par son vendredi
const pickupFriday = (order: Order) => addDays(pickupDate(order), order.pickupDate === 'samedi' ? -1 : 0)

const lastFriday = (today: string) => addDays(today, -((new Date(today).getUTCDay() + 2) % 7))

const bucketOf = (friday: string, unit: Unit) => (unit === 'week' ? friday : friday.slice(0, 7))

// Les dernières semaines ou les derniers mois, du plus ancien au plus récent
function lastBuckets(friday: string, unit: Unit, count: number): string[] {
  const [year, month] = friday.split('-').map(Number)
  return Array.from({ length: count }, (_, i) => {
    const back = count - 1 - i
    return unit === 'week'
      ? addDays(friday, -7 * back)
      : new Date(Date.UTC(year, month - 1 - back)).toISOString().slice(0, 7)
  })
}

// Une vente est une commande remise au client et payée
export function salesReport(orders: Order[], period: Period, today: string) {
  const { unit, count } = PERIODS[period]
  const sold = orders.filter((o) => o.status === 'picked_up').map((order) => ({ order, friday: pickupFriday(order) }))
  const pending = orders.filter((o) => o.status !== 'picked_up' && o.status !== 'cancelled')

  // Un week-end de retrait encore en cours ne compte qu'à partir de sa première vente
  const end = sold.reduce((max, { friday }) => (friday > max ? friday : max), lastFriday(addDays(today, -2)))
  const keys = lastBuckets(end, unit, count * 2)
  const buckets = keys.slice(count).map((key) => ({ key, total: 0, orders: 0 }))
  const products = new Map<string, ProductSales>()
  let previousTotal = 0

  for (const { order, friday } of sold) {
    const index = keys.indexOf(bucketOf(friday, unit))
    if (index < 0) continue
    const isCurrent = index >= count
    if (isCurrent) {
      buckets[index - count].total += order.total
      buckets[index - count].orders += 1
    } else {
      previousTotal += order.total
    }
    for (const item of order.items) {
      const key = `${item.id}|${item.unit}`
      const entry = products.get(key)
        ?? { id: item.id, name: item.name, unit: item.unit, quantity: 0, total: 0, previousTotal: 0 }
      if (isCurrent) {
        entry.quantity += item.quantity
        entry.total += item.price * item.quantity
      } else {
        entry.previousTotal += item.price * item.quantity
      }
      products.set(key, entry)
    }
  }

  return {
    buckets,
    total: buckets.reduce((sum, b) => sum + b.total, 0),
    orderCount: buckets.reduce((sum, b) => sum + b.orders, 0),
    previousTotal,
    // Sans ventes dès le début de la période précédente, la comparaison serait trompeuse
    comparable: sold.some(({ friday }) => bucketOf(friday, unit) <= keys[0]),
    products: [...products.values()].filter((p) => p.quantity > 0).sort((a, b) => b.total - a.total),
    pending: { count: pending.length, total: pending.reduce((sum, o) => sum + o.total, 0) },
  }
}

// Haut de l'axe : un chiffre rond, facile à couper en deux
export function niceMax(value: number): number {
  if (value <= 0) return 10
  const power = 10 ** Math.floor(Math.log10(value))
  return [1, 2, 4, 6, 8, 10].map((step) => step * power).find((candidate) => candidate >= value)!
}
