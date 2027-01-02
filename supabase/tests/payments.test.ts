// Acomptes et remboursements, avec une base et un Mollie simulés.
// Lancer : node --test --experimental-strip-types supabase/tests/payments.test.ts
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { orderEmail } from '../functions/server/emails.ts'
import type { MollieApi, MolliePayment, MollieRefund } from '../functions/server/mollie.ts'
import { paymentService, type PaymentRow } from '../functions/server/payments.ts'

const ORDER = { id: 'CMD-1', deposit: 10, paymentMethod: 'card', locale: 'nl', status: 'pending' }

async function setup() {
  let row: PaymentRow | null = null
  const order = { ...ORDER }
  const remote: MolliePayment = {
    id: 'tr_1', mode: 'test', status: 'open', amount: { value: '10.00' },
    _links: { checkout: { href: 'https://pay.example' } }, _embedded: { refunds: [] },
  }
  const refunds = remote._embedded!.refunds!
  const log = { created: [] as any[], refundKeys: [] as string[], cancels: 0, paidEmails: 0 }
  const fail = { get: false, refund: '' as '' | 'refused' | 'timeout' }

  const api: MollieApi = {
    create: async (payment) => { log.created.push(payment); return remote },
    get: async () => { if (fail.get) throw new Error('down'); return structuredClone(remote) },
    cancel: async () => { remote.status = 'canceled'; return remote },
    refund: async (_id, amount, _orderId, key) => {
      if (fail.refund === 'refused') throw new Error('refused')
      const refund: MollieRefund = { id: `re_${refunds.length}`, status: 'pending', amount: { value: amount.toFixed(2) } }
      // Comme Mollie : la même clé ne crée qu'un remboursement
      if (!log.refundKeys.includes(key)) { log.refundKeys.push(key); refunds.push(refund) }
      if (fail.refund === 'timeout') throw new Error('timeout')
      return refund
    },
  }
  const service = paymentService({
    api,
    store: {
      insert: async (inserted) => { row = { ...inserted } },
      byOrder: async () => row && { ...row },
      byPayment: async () => row && { ...row },
      save: async (_id, update) => { row = { ...row!, ...update } },
      markPaid: async () => { const first = row!.status !== 'paid'; row = { ...row!, status: 'paid' }; return first },
    },
    getOrder: async () => ({ ...order }),
    cancelOrder: async () => { if (order.status !== 'cancelled') { order.status = 'cancelled'; log.cancels++ } },
    onPaid: async () => { log.paidEmails++ },
  })
  const checkoutUrl = await service.start(order, 'https://site.example', 'https://hook.example')
  return { service, order, remote, refunds, log, fail, checkoutUrl, row: () => row!, notify: () => service.sync(row!) }
}

test("l'acompte est demandé à Mollie, dans la langue du client", async () => {
  const { log, checkoutUrl, row } = await setup()
  assert.equal(checkoutUrl, 'https://pay.example')
  assert.equal(log.created[0].amount, 10)
  assert.equal(log.created[0].locale, 'nl_BE')
  assert.equal(log.created[0].redirectUrl, 'https://site.example/confirmation?order=CMD-1')
  assert.equal(row().test_mode, true)
})

test('un acompte payé prévient le client une seule fois, même avec deux notifications', async () => {
  const { remote, log, notify, row, order } = await setup()
  remote.status = 'paid'
  await Promise.all([notify(), notify()])
  assert.equal(log.paidEmails, 1)
  assert.equal(row().status, 'paid')
  assert.equal(order.status, 'pending')
  assert.equal(log.refundKeys.length, 0)
})

test('une réponse en retard ne fait pas oublier que l’acompte est payé', async () => {
  const { service, remote, log, notify, row } = await setup()
  const before = structuredClone(remote)
  const slow = paymentService({
    api: { get: async () => { remote.status = 'paid'; await notify(); return before } } as unknown as MollieApi,
    store: { save: async () => assert.fail('rien à noter') } as any,
    getOrder: async () => ORDER, cancelOrder: async () => {}, onPaid: async () => {},
  })
  await slow.sync(row())
  await service.sync(row())
  assert.deepEqual([row().status, log.paidEmails], ['paid', 1])
})

test('un paiement abandonné annule la commande sans rien rembourser', async () => {
  const { remote, log, notify, row } = await setup()
  remote.status = 'expired'
  await notify()
  await notify()
  assert.deepEqual([log.cancels, log.paidEmails, log.refundKeys.length, row().status], [1, 0, 0, 'failed'])
})

test("annuler une commande payée rembourse l'acompte une seule fois", async () => {
  const { service, order, remote, refunds, notify, row } = await setup()
  remote.status = 'paid'
  await notify()
  order.status = 'cancelled'
  await Promise.all([service.settleCancelled('CMD-1'), notify()])
  await service.settleCancelled('CMD-1', { retryRefund: true })
  assert.deepEqual(refunds.map((r) => r.amount.value), ['10.00'])
  assert.equal(row().refund_status, 'requested')
  refunds[0].status = 'refunded'
  await notify()
  assert.equal(row().refund_status, 'done')
})

test("un paiement qui aboutit après l'annulation est remboursé", async () => {
  const { service, order, remote, refunds, log, notify } = await setup()
  order.status = 'cancelled'
  await service.settleCancelled('CMD-1')
  assert.equal(refunds.length, 0)
  remote.status = 'paid'
  await notify()
  assert.equal(refunds.length, 1)
  assert.equal(log.paidEmails, 0)
})

test('annuler avant le paiement ferme la page de paiement', async () => {
  const { service, order, remote, notify, row } = await setup()
  remote.isCancelable = true
  order.status = 'cancelled'
  await service.settleCancelled('CMD-1')
  assert.equal(remote.status, 'canceled')
  await notify()
  assert.equal(row().status, 'failed')
})

test("si Mollie est en panne, l'admin peut relancer le remboursement", async () => {
  const { service, order, remote, refunds, fail, notify } = await setup()
  remote.status = 'paid'
  await notify()
  order.status = 'cancelled'
  fail.get = true
  assert.equal((await service.settleCancelled('CMD-1'))!.refund_status, 'failed')
  fail.get = false
  assert.equal((await service.settleCancelled('CMD-1', { retryRefund: true }))!.refund_status, 'requested')
  assert.equal(refunds.length, 1)
})

test('une réponse perdue ne fait pas rembourser deux fois', async () => {
  const { service, order, remote, refunds, fail, notify } = await setup()
  remote.status = 'paid'
  await notify()
  order.status = 'cancelled'
  fail.refund = 'timeout'
  assert.equal((await service.settleCancelled('CMD-1'))!.refund_status, 'failed')
  fail.refund = ''
  assert.equal((await service.settleCancelled('CMD-1', { retryRefund: true }))!.refund_status, 'requested')
  assert.equal(refunds.length, 1)
})

test('un remboursement refusé par la banque attend une décision, puis repart', async () => {
  const { service, order, remote, refunds, notify, row } = await setup()
  remote.status = 'paid'
  order.status = 'cancelled'
  await notify()
  refunds[0].status = 'failed'
  await notify()
  assert.equal(refunds.length, 1)
  assert.equal(row().refund_status, 'failed')
  await service.settleCancelled('CMD-1', { retryRefund: true })
  assert.equal(refunds.length, 2)
  assert.equal(row().refund_status, 'requested')
})

test('un remboursement partiel déjà fait dans Mollie est complété, pas doublé', async () => {
  const { service, order, remote, refunds, notify, row } = await setup()
  remote.status = 'paid'
  await notify()
  refunds.push({ id: 're_x', status: 'queued', amount: { value: '4.00' } })
  order.status = 'cancelled'
  await service.settleCancelled('CMD-1')
  assert.deepEqual(refunds.map((r) => r.amount.value), ['4.00', '6.00'])
  assert.equal(row().refund_status, 'waiting')
})

test("l'e-mail d'annulation annonce le remboursement seulement s'il a lieu", () => {
  const order = {
    ...ORDER, locale: 'fr', customerName: 'Anne', pickupDate: 'samedi', createdAt: '2027-01-04T10:00:00Z',
    items: [{ name: 'Œufs', price: 2.5, unit: 'boîte', quantity: 2 }],
  }
  assert.match(orderEmail('cancelled', order, 10).text, /acompte de 10,00\s€ est remboursé/)
  assert.ok(!orderEmail('cancelled', order).text.includes('est remboursé'))
})
