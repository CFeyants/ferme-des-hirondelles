import assert from 'node:assert/strict'
import { test } from 'node:test'
import { toCsv } from './csv.ts'
import { formatQuantity } from './format.ts'
import type { Order } from './orders.ts'
import { pickupDate } from './pickup.ts'
import { niceMax, salesReport } from './sales.ts'

const order = (createdAt: string, day: string) => pickupDate({ createdAt, pickupDate: day })

test('une commande de la semaine est retirée le week-end suivant', () => {
  assert.equal(order('2026-12-27T09:00:00Z', 'vendredi'), '2027-01-01') // dimanche
  assert.equal(order('2026-12-27T09:00:00Z', 'samedi'), '2027-01-02')
  assert.equal(order('2026-12-31T20:00:00Z', 'vendredi'), '2027-01-01') // jeudi soir
})

test('une commande passée vendredi ou samedi compte pour la semaine suivante', () => {
  assert.equal(order('2027-01-01T10:00:00Z', 'vendredi'), '2027-01-08')
  assert.equal(order('2027-01-01T10:00:00Z', 'samedi'), '2027-01-09')
  assert.equal(order('2027-01-02T10:00:00Z', 'vendredi'), '2027-01-08')
  assert.equal(order('2027-01-02T10:00:00Z', 'samedi'), '2027-01-09')
})

test('le jour est celui de Bruxelles, pas celui du serveur', () => {
  // 23 h 30 UTC le samedi : déjà dimanche à la ferme
  assert.equal(order('2026-12-26T23:30:00Z', 'vendredi'), '2027-01-01')
  // 22 h 30 UTC un jeudi d'été : déjà vendredi à la ferme
  assert.equal(order('2026-07-02T22:30:00Z', 'vendredi'), '2026-07-10')
})

test('les quantités se lisent en grammes, en kilos ou en pièces', () => {
  assert.equal(formatQuantity(0.25, 'kg'), '250 g')
  assert.equal(formatQuantity(1.5, 'kg'), '1,5 kg')
  assert.equal(formatQuantity(2, 'botte'), '2 × botte')
})

test("l'export ne laisse passer ni formule ni guillemet", () => {
  assert.equal(toCsv([['=1+1', 'a"b', 12.5]]), '\ufeff"\'=1+1";"a""b";12,5')
})

const sale = (createdAt: string, total: number, extra: Partial<Order> = {}): Order => ({
  id: createdAt, customerName: '', customerEmail: '', total, status: 'picked_up', pickupDate: 'vendredi', createdAt,
  items: [{ id: '1', name: 'Lard', price: total, unit: 'kg', quantity: 1 }], ...extra,
})

test('les ventes sont groupées par week-end, seulement si la commande est remise', () => {
  const report = salesReport([
    sale('2027-01-12T10:00:00Z', 10),
    sale('2027-01-13T10:00:00Z', 20, { pickupDate: 'samedi' }), // même week-end
    sale('2027-01-05T10:00:00Z', 5),
    sale('2027-01-12T11:00:00Z', 100, { status: 'cancelled' }),
    sale('2027-01-12T12:00:00Z', 7, { status: 'confirmed' }),
  ], '4w', '2027-01-17')
  assert.deepEqual(report.buckets.map((b) => [b.key, b.total, b.orders]), [
    ['2026-12-25', 0, 0], ['2027-01-01', 0, 0], ['2027-01-08', 5, 1], ['2027-01-15', 30, 2],
  ])
  assert.equal(report.total, 35)
  assert.deepEqual(report.pending, { count: 1, total: 7 })
  assert.equal(report.comparable, false)
})

test('la période se compare à la précédente, par produit aussi', () => {
  const old = Array.from({ length: 4 }, (_, i) => sale(`2026-12-${String(1 + 7 * i).padStart(2, '0')}T10:00:00Z`, 10))
  const report = salesReport([...old, sale('2027-01-12T10:00:00Z', 60)], '4w', '2027-01-24')
  assert.equal(report.previousTotal, 40)
  assert.equal(report.comparable, true)
  assert.deepEqual([report.products[0].total, report.products[0].previousTotal], [60, 40])
})

test('les 12 mois passent la nouvelle année', () => {
  const { buckets } = salesReport([sale('2026-12-29T10:00:00Z', 10)], '12m', '2027-01-05')
  assert.deepEqual([buckets[0].key, buckets[11].key, buckets[11].total], ['2026-02', '2027-01', 10])
})

test("l'axe s'arrête à un chiffre rond", () => {
  assert.deepEqual([0, 37, 100, 101, 850].map(niceMax), [10, 40, 100, 200, 1000])
})

test("un week-end de retrait en cours n'apparaît qu'à sa première vente", () => {
  const lastBucket = (orders: Order[]) => salesReport(orders, '4w', '2027-01-15').buckets[3].key
  assert.equal(lastBucket([]), '2027-01-08')
  assert.equal(lastBucket([sale('2027-01-12T10:00:00Z', 10)]), '2027-01-15')
})
