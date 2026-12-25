// Stock et caisse, avec une vraie base PostgreSQL et une fausse caisse Loyverse.
//
//   TEST_DATABASE_URL=postgres://postgres@localhost/postgres \
//     node --test --experimental-strip-types supabase/tests/till.test.ts
//
// Chaque test crée sa propre base puis la supprime. Rien ne contacte la vraie caisse.
import assert from 'node:assert/strict'
import { execFile, execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { dirname, join } from 'node:path'
import { test, type TestContext } from 'node:test'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'
import { syncTill, tillApi } from '../functions/server/loyverse.ts'

const SERVER = process.env.TEST_DATABASE_URL
if (!SERVER) throw new Error('TEST_DATABASE_URL is required')
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const run = promisify(execFile)
const FLAGS = ['-X', '-q', '-A', '-t', '-v', 'ON_ERROR_STOP=1']
let databases = 0

const literal = (value: unknown): string =>
  value === null || value === undefined ? 'NULL'
  : typeof value === 'object' ? `${literal(JSON.stringify(value))}::jsonb`
  : typeof value === 'string' ? `'${value.replaceAll("'", "''")}'`
  : String(value)

async function openDatabase(t: TestContext) {
  const name = `till_test_${process.pid}_${databases++}`
  execFileSync('psql', [SERVER!, ...FLAGS, '-c', `CREATE DATABASE ${name}`])
  t.after(() => execFileSync('psql', [SERVER!, ...FLAGS, '-c', `DROP DATABASE ${name} WITH (FORCE)`]))
  const url = new URL(SERVER!)
  url.pathname = `/${name}`
  for (const file of ['tests/supabase_stub.sql', 'migrations/products.sql', 'migrations/till_stock.sql']) {
    execFileSync('psql', [url.href, ...FLAGS, '-f', join(ROOT, file)], { stdio: ['ignore', 'ignore', 'pipe'] })
  }
  const sql = async (query: string) => {
    try {
      return (await run('psql', [url.href, ...FLAGS, '-c', query])).stdout.trim()
    } catch (error) {
      throw new Error((error as { stderr: string }).stderr.match(/ERROR:\s+(.*)/)?.[1] ?? String(error))
    }
  }
  // Comme Supabase : avec le rôle de la fonction serveur
  const rpc = async (fn: string, args: Record<string, unknown> = {}) => {
    const params = Object.entries(args).filter(([, v]) => v !== undefined).map(([k, v]) => `${k} => ${literal(v)}`)
    const out = await sql(`SET ROLE service_role; SELECT coalesce(json_agg(r), '[]') FROM public.${fn}(${params}) r`)
    return JSON.parse(out)
  }
  return { sql, rpc }
}

// Une caisse qui se comporte comme Loyverse : total absolu, tickets, coupures à la demande.
async function openTill(t: TestContext, stock: Record<string, number>) {
  const till = {
    stock,
    writes: [] as number[],
    receipts: [] as { created_at: string; line_items: { variant_id: string }[] }[],
    // Pour simuler une vente ou une panne à un moment précis
    beforeWrite: () => {},
    failWrite: undefined as undefined | 'refused' | 'before' | 'after',
    down: false,
    sell(variant: string, quantity: number) {
      till.stock[variant] = Math.round((till.stock[variant] - quantity) * 1000) / 1000
      till.receipts.push({ created_at: new Date().toISOString(), line_items: [{ variant_id: variant }] })
    },
  }
  const levels = () => Object.entries(till.stock).map(([variant_id, in_stock]) =>
    ({ variant_id, store_id: 'S', in_stock, updated_at: new Date().toISOString() }))
  const server = createServer(async (request, response) => {
    const url = new URL(request.url!, 'http://till')
    const reply = (status: number, body: unknown) => response.writeHead(status).end(JSON.stringify(body))
    if (till.down) return reply(503, {})
    if (request.headers.authorization !== 'Bearer test') return reply(401, {})
    if (url.pathname === '/receipts') {
      const since = url.searchParams.get('created_at_min')!
      return reply(200, { receipts: till.receipts.filter((r) => r.created_at >= since) })
    }
    if (request.method === 'GET') {
      const wanted = url.searchParams.get('variant_ids')
      const all = levels().filter((l) => !wanted || l.variant_id === wanted)
      // Une ligne par page, pour vérifier que toutes les pages sont lues
      const from = Number(url.searchParams.get('cursor') ?? 0)
      return reply(200, { inventory_levels: all.slice(from, from + 1), ...(from + 1 < all.length && { cursor: String(from + 1) }) })
    }
    let body = ''
    for await (const chunk of request) body += chunk
    till.beforeWrite()
    if (till.failWrite === 'refused') return reply(429, {})
    if (till.failWrite === 'before') return request.socket.destroy()
    const [level] = JSON.parse(body).inventory_levels
    till.stock[level.variant_id] = level.stock_after
    till.writes.push(level.stock_after)
    if (till.failWrite === 'after') return request.socket.destroy()
    reply(200, { inventory_levels: levels() })
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  t.after(() => server.close())
  const { port } = server.address() as AddressInfo
  return { till, api: tillApi({ token: 'test', baseUrl: `http://127.0.0.1:${port}` }) }
}

// Saucisses (120, au kilo) et poulets (130, à la pièce) reliés à la caisse ; le lard (123) ne l'est pas.
async function setup(t: TestContext, mode: 'caisse' | 'essai' | 'site', stock = { V120: 10, V130: 5 }) {
  const { sql, rpc } = await openDatabase(t)
  const { till, api } = await openTill(t, stock)
  await sql(`UPDATE till_settings SET mode = '${mode}'`)
  await rpc('link_till_product', { p_product_id: '120', p_variant_id: 'V120', p_store_id: 'S' })
  await rpc('link_till_product', { p_product_id: '130', p_variant_id: 'V130', p_store_id: 'S' })
  const sync = () => syncTill(rpc, api)
  await sync()
  return {
    sql, rpc, till, sync,
    order: (id: string, items: Record<string, number>) => rpc('create_order', {
      p_order: { id, status: 'pending', isPrepared: false, stockReserved: true,
        items: Object.entries(items).map(([product, quantity]) => ({ id: product, quantity })) },
    }),
    update: async (id: string, change: object) => (await rpc('update_order', { p_order_id: id, p_update: change }))[0],
    available: async (id: string) => Number(await sql(`SELECT stock_quantity FROM products WHERE id = '${id}'`)),
    movements: () => sql(`SELECT string_agg(change::float || ' ' || status, ', ' ORDER BY id) FROM till_movements`),
    alerts: async () => Number(await sql('SELECT count(*) FROM till_movements WHERE alert IS NOT NULL')),
    // Fait comme si l'envoi interrompu datait de plus de cinq minutes
    age: () => sql(`UPDATE till_movements SET updated_at = updated_at - interval '6 minutes'`),
  }
}

const PREPARED = { isPrepared: true }
const COLLECTED = { status: 'picked_up' }
const CANCELLED = { status: 'cancelled' }

test('une vente en caisse change le stock du site', async (t) => {
  const s = await setup(t, 'caisse')
  assert.equal(await s.available('120'), 10)
  s.till.sell('V120', 1.25)
  await s.sync()
  assert.equal(await s.available('120'), 8.75)
})

test('plus de stock, plus de commande', async (t) => {
  const s = await setup(t, 'caisse')
  await s.order('A', { 130: 5 })
  assert.equal(await s.available('130'), 0)
  await assert.rejects(s.order('B', { 120: 1, 130: 1 }), /insufficient_stock:130/)
  assert.equal(await s.available('120'), 10) // tout ou rien
  await s.sync()
  assert.equal(await s.available('130'), 0) // la lecture n'efface pas la réservation
})

test('commandes simultanées : jamais plus que le stock, même pendant une lecture', async (t) => {
  const s = await setup(t, 'caisse')
  const results = await Promise.allSettled([
    ...Array.from({ length: 9 }, (_, i) => s.order(`C${i}`, { 130: 1 })), s.sync(), s.sync(),
  ])
  assert.equal(results.slice(0, 9).filter((r) => r.status === 'fulfilled').length, 5)
  assert.equal(await s.available('130'), 0)
})

test('mode caisse : le ticket fait baisser le stock, le site n’écrit jamais', async (t) => {
  const s = await setup(t, 'caisse')
  await s.order('A', { 120: 2 })
  await s.update('A', PREPARED)
  await s.sync()
  assert.equal(await s.available('120'), 8)
  s.till.sell('V120', 2)
  await s.update('A', COLLECTED)
  await s.sync()
  assert.equal(await s.available('120'), 8)
  assert.deepEqual(s.till.writes, [])
})

test('mode essai : tout est noté, rien n’est envoyé', async (t) => {
  const s = await setup(t, 'essai')
  await s.order('A', { 120: 2 })
  await s.update('A', PREPARED)
  await s.update('A', CANCELLED)
  await s.sync()
  assert.equal(await s.movements(), '-2 simulated, 2 simulated')
  assert.equal(await s.available('120'), 10)
  assert.deepEqual(s.till.writes, [])
})

test('mode site : la préparation baisse la caisse une seule fois', async (t) => {
  const s = await setup(t, 'site')
  await s.order('A', { 120: 2.5, 130: 1 })
  await s.sync()
  assert.deepEqual(s.till.writes, []) // réservé seulement
  await s.update('A', PREPARED)
  await s.update('A', PREPARED) // double clic
  assert.equal(await s.available('120'), 7.5) // inchangé pour les clients
  await Promise.all([s.sync(), s.sync(), s.sync()])
  await s.update('A', COLLECTED)
  await s.sync()
  assert.deepEqual(s.till.stock, { V120: 7.5, V130: 4 })
  assert.equal(s.till.writes.length, 2)
  assert.equal(await s.available('120'), 7.5)
  assert.equal(await s.alerts(), 0)
})

test('annulation avant l’envoi : rien ne part ; après l’envoi : le stock revient', async (t) => {
  const s = await setup(t, 'site')
  await s.order('A', { 120: 2 })
  await s.update('A', PREPARED)
  await s.update('A', CANCELLED)
  await s.sync()
  assert.deepEqual(s.till.writes, [])
  await s.order('B', { 120: 3 })
  await s.update('B', PREPARED)
  await s.sync()
  assert.equal(s.till.stock.V120, 7)
  await s.update('B', CANCELLED)
  assert.equal(await s.available('120'), 10)
  await s.sync()
  assert.equal(s.till.stock.V120, 10)
  assert.equal(await s.available('120'), 10)
  await assert.rejects(s.update('B', PREPARED), /order_cancelled/)
})

test('préparée, plus préparée, préparée : une seule sortie au total', async (t) => {
  const s = await setup(t, 'site')
  await s.order('A', { 120: 2 })
  for (const isPrepared of [true, false, true]) {
    await s.update('A', { isPrepared })
    await s.sync()
  }
  assert.equal(s.till.stock.V120, 8)
  assert.equal(await s.available('120'), 8)
})

test('refus de la caisse : renvoyé au passage suivant', async (t) => {
  const s = await setup(t, 'site')
  await s.order('A', { 120: 2 })
  await s.update('A', PREPARED)
  s.till.failWrite = 'refused'
  await assert.rejects(s.sync())
  s.till.failWrite = undefined
  await s.sync()
  assert.deepEqual(s.till.writes, [8])
})

for (const failure of ['before', 'after'] as const) {
  test(`coupure ${failure === 'before' ? 'avant' : 'après'} l’écriture : jamais de double sortie`, async (t) => {
    const s = await setup(t, 'site')
    await s.order('A', { 120: 2 })
    await s.update('A', PREPARED)
    s.till.failWrite = failure
    await assert.rejects(s.sync())
    s.till.failWrite = undefined
    await s.sync()
    assert.equal(await s.movements(), '-2 sending') // on attend avant de vérifier
    await s.age()
    await s.sync()
    assert.equal(s.till.stock.V120, 8)
    assert.equal(s.till.writes.length, 1)
    assert.equal(await s.available('120'), 8)
  })
}

test('coupure puis vente : le site s’arrête pour ce produit et attend une décision', async (t) => {
  const s = await setup(t, 'site')
  await s.order('A', { 120: 2 })
  await s.order('B', { 120: 1, 130: 1 })
  await s.update('A', PREPARED)
  s.till.failWrite = 'after'
  await assert.rejects(s.sync())
  s.till.failWrite = undefined
  s.till.sell('V120', 0.5)
  s.till.receipts[0].created_at = '2026-01-01T00:00:00Z' // vente bien antérieure à la prochaine écriture
  await s.age()
  await s.update('B', PREPARED)
  await s.sync()
  assert.equal(await s.movements(), '-2 review, -1 pending, -1 sent')
  assert.ok(await s.available('120') <= 6.5) // jamais plus que le réel
  await s.rpc('resolve_till_movement', { p_id: 1, p_done: true })
  await s.sync()
  assert.equal(s.till.stock.V120, 6.5)
  assert.equal(await s.available('120'), 6.5)
  assert.equal(await s.alerts(), 0)
})

test('vente en caisse pendant l’écriture : signalée', async (t) => {
  const s = await setup(t, 'site')
  await s.order('A', { 120: 2 })
  await s.update('A', PREPARED)
  s.till.beforeWrite = () => s.till.sell('V120', 1)
  await s.sync()
  assert.equal(await s.movements(), '-2 sent')
  assert.equal(await s.alerts(), 1)
})

test('stock insuffisant ou quantité inhabituelle : rien n’est écrit', async (t) => {
  const s = await setup(t, 'site', { V120: 100, V130: 5 })
  await s.order('A', { 130: 2 })
  await s.order('B', { 120: 60 })
  s.till.sell('V130', 4)
  await s.update('A', PREPARED)
  await s.update('B', PREPARED)
  await s.sync()
  assert.deepEqual(s.till.writes, [])
  assert.equal(await s.movements(), '-2 review, -60 review')
})

test('caisse en panne : le site garde le dernier stock connu et note l’erreur', async (t) => {
  const s = await setup(t, 'site')
  s.till.down = true
  await s.order('A', { 120: 2 })
  await s.update('A', PREPARED)
  await assert.rejects(s.sync())
  assert.equal(await s.available('120'), 8)
  assert.match(await s.sql('SELECT last_error FROM till_settings'), /503/)
  s.till.down = false
  await s.sync()
  assert.equal(s.till.stock.V120, 8)
  assert.equal(await s.sql('SELECT last_error IS NULL FROM till_settings'), 't')
})

test('arrêt d’urgence : repasser en mode caisse suspend les envois', async (t) => {
  const s = await setup(t, 'site')
  await s.order('A', { 120: 2 })
  await s.update('A', PREPARED)
  await s.sql(`UPDATE till_settings SET mode = 'caisse'`)
  await s.sync()
  assert.deepEqual(s.till.writes, [])
  assert.equal(await s.available('120'), 8)
})

test('une lecture plus ancienne n’écrase pas une plus récente', async (t) => {
  const s = await setup(t, 'caisse')
  await s.rpc('record_till_levels', { p_levels: [
    { variant_id: 'V120', store_id: 'S', in_stock: 99, updated_at: '2020-01-01T00:00:00Z' }] })
  assert.equal(await s.available('120'), 10)
})

test('produit non relié : comme avant', async (t) => {
  const s = await setup(t, 'site')
  await s.order('A', { 123: 5 })
  assert.equal(await s.available('123'), 15)
  await s.update('A', PREPARED)
  await s.update('A', CANCELLED)
  assert.equal(await s.available('123'), 20)
  assert.equal(await s.movements(), '')
})

test('marge gardée pour le magasin', async (t) => {
  const s = await setup(t, 'caisse')
  await s.rpc('link_till_product', { p_product_id: '130', p_variant_id: 'V130', p_store_id: 'S', p_margin: 2 })
  assert.equal(await s.available('130'), 0) // rien avant la première lecture
  await s.sync()
  assert.equal(await s.available('130'), 3)
})

test('droits : le stock relié ne se saisit pas, et seuls les admins consultent', async (t) => {
  const s = await setup(t, 'caisse')
  const user = '00000000-0000-0000-0000-000000000001'
  const as = (aal: string, query: string) => s.sql(
    `SET request.jwt.claims = '{"sub":"${user}","aal":"${aal}"}'; SET ROLE authenticated; ${query}`)
  await s.sql(`INSERT INTO auth.users SELECT '${user}', 'francoisderidder1995@gmail.com', now()`)
  await assert.rejects(as('aal2', `UPDATE products SET stock_quantity = 50 WHERE id = '120'`), /stock_managed_by_till/)
  await as('aal2', `UPDATE products SET price = 13, stock_quantity = stock_quantity WHERE id = '120'`)
  await as('aal2', `UPDATE products SET stock_quantity = 50 WHERE id = '123'`)
  assert.equal(await as('aal2', 'SELECT count(*) FROM till_links'), '2')
  assert.equal(await as('aal1', 'SELECT count(*) FROM till_links'), '0')
  await assert.rejects(as('aal2', `UPDATE till_settings SET mode = 'site'`), /permission denied/)
  await assert.rejects(as('aal2', `SELECT claim_till_movement()`), /permission denied/)
})

test('la migration peut être relancée et reprend les commandes existantes', async (t) => {
  const s = await setup(t, 'caisse')
  await s.sql(`INSERT INTO kv_store_eb0bde5e VALUES ('order:OLD',
    '{"id":"OLD","status":"pending","isPrepared":false,"stockReserved":true,"items":[{"id":"123","quantity":4}]}')`)
  await s.order('A', { 120: 2 })
  await s.sql(readFileSync(join(ROOT, 'migrations/till_stock.sql'), 'utf8'))
  await s.update('OLD', CANCELLED)
  assert.equal(await s.available('123'), 24)
  assert.equal(await s.available('120'), 8)
})
