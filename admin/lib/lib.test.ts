import assert from 'node:assert/strict'
import { test } from 'node:test'
import { toCsv } from './csv.ts'
import { formatQuantity } from './format.ts'
import { pickupDate } from './pickup.ts'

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
