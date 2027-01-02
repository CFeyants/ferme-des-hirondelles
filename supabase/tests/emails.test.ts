// E-mails, commandes et newsletter, avec une base et un Brevo simulés.
// Lancer : node --test --experimental-strip-types supabase/tests/emails.test.ts
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { orderEmail } from '../functions/server/emails.ts'
import { sendEmail, newsletterReady } from '../functions/server/brevo.ts'
import { monthlyCampaign, parseProductIds } from '../functions/server/campaigns.ts'
import { buildOrder, parseCustomer } from '../functions/server/orders.ts'

const env: Record<string, string> = {}
;(globalThis as any).Deno = { env: { get: (name: string) => env[name] } }

const input = {
  customerName: 'Anne <b>Peeters</b>', customerEmail: 'anne@example.com', customerPhone: '0470',
  pickupDate: 'samedi', paymentMethod: 'card', locale: 'nl',
}
const products = [
  { id: '1', name: 'Saucisses', name_nl: 'Worsten', name_en: '', price: '12.00', unit: 'kg' },
  { id: '2', name: 'Œufs <i>', name_nl: '', name_en: '', price: '2.50', unit: 'boîte' },
]
const order = (locale: unknown) => ({
  ...buildOrder(parseCustomer({ ...input, locale }), [{ id: '1', quantity: 0.25 }, { id: '2', quantity: 2 }], products, 'u'),
  createdAt: '2027-01-04T10:00:00Z',
})

test("l'e-mail donne la date exacte, les noms traduits et les montants", () => {
  const { subject, html, text } = orderEmail('received', order('nl'))
  assert.match(subject, /goed ontvangen/)
  assert.match(text, /zaterdag 9 januari/)
  assert.match(text, /0,25 kg Worsten/)
  assert.match(text, /2 × Œufs/)
  assert.match(text, /Totaal : €\s8,00/)
  assert.ok(!html.includes('<i>'))
})

test('une langue inconnue ou absente donne le français', () => {
  assert.match(orderEmail('ready', order('de')).text, /samedi 9 janvier/)
  const { locale, deposit, remainingBalance, ...old } = order('fr')
  const { text } = orderEmail('ready', old)
  assert.match(text, /^Bonjour Anne,/)
  assert.ok(!text.includes('Acompte'))
})

test("une annulation n'invite ni à venir ni à payer", () => {
  const { text } = orderEmail('cancelled', order('fr'))
  assert.ok(!text.includes('Retrait') && !text.includes('Solde'))
})

test("un envoi refusé ou non réglé ne fait pas échouer la commande", async () => {
  const email = orderEmail('received', order('fr'))
  const realFetch = globalThis.fetch
  try {
    globalThis.fetch = () => assert.fail('aucun appel attendu')
    assert.equal(await sendEmail('a@example.com', email), false)
    Object.assign(env, { BREVO_API_KEY: 'k', EMAIL_FROM: 'ferme@example.com' })
    globalThis.fetch = async () => new Response('{}', { status: 401 })
    assert.equal(await sendEmail('a@example.com', email), false)
    let sent: any
    globalThis.fetch = async (_url, init) => { sent = JSON.parse(init!.body as string); return new Response('{}', { status: 201 }) }
    assert.equal(await sendEmail('a@example.com', email), true)
    assert.deepEqual(sent.to, [{ email: 'a@example.com' }])
    assert.equal(sent.replyTo.email, 'ferme@example.com')
  } finally {
    globalThis.fetch = realFetch
  }
})

test('la newsletter reste fermée tant que les trois listes manquent', () => {
  Object.assign(env, { BREVO_LIST_FR: '1', BREVO_LIST_NL: '2' })
  assert.equal(newsletterReady(), false)
  env.BREVO_LIST_EN = '3'
  assert.equal(newsletterReady(), true)
})

test('la newsletter du mois sépare les nouveautés et ne laisse passer ni HTML ni accolades du catalogue', () => {
  const now = new Date('2027-03-10T10:00:00Z')
  const product = (fields: object) => ({
    name: 'Colis', description: '{{ contact.EMAIL }} <b>', price: 45, unit: 'colis', image: '', name_nl: 'Pakket', description_nl: '', created_at: '2027-03-01T00:00:00Z', ...fields,
  })
  const { subject, html } = monthlyCampaign([product({}), product({ name_nl: 'Worst', created_at: '2026-12-27T00:00:00Z' })], 'nl', now)
  assert.equal(subject, 'Op de boerderij in maart')
  const [fresh, also] = [html.indexOf('Nieuw deze maand'), html.indexOf('Ook bij ons')]
  assert.ok(fresh < html.indexOf('Pakket') && html.indexOf('Pakket') < also && also < html.indexOf('Worst'))
  assert.match(html, /\/ pakket/)
  assert.deepEqual(html.match(/\{\{.*?\}\}/g), ['{{ unsubscribe }}'])
  assert.ok(!html.includes('<b>'))
  assert.ok(!monthlyCampaign([product({})], 'fr', now).html.includes('À retrouver aussi'))
})

test('le choix de produits est vérifié', () => {
  assert.deepEqual(parseProductIds({ productIds: ['1', '1', '2'] }), ['1', '2'])
  for (const productIds of [undefined, [], [1], Array(13).fill('1')]) assert.throws(() => parseProductIds({ productIds }))
})
