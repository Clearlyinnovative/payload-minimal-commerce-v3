// `npm run orders:check`: overdue checkouts are ended or recorded, always on Stripe's word.
import { execFile } from 'node:child_process'
import { createServer, type Server } from 'node:http'
import { sql } from '@payloadcms/db-postgres'
import { afterAll, beforeAll, beforeEach, expect, test, vi } from 'vitest'
import { GET as checkRoute } from '@/app/(shop)/orders-check/route'
import { checkOrders } from '@/store/buy'
import { env } from '@/env'
import { testEnv } from './env'
import { fakeStripe, pay } from './fake-stripe'
import { backOut, buy, deliver, EXPIRED, leftOf, makeProduct, ordersOf, PAID, pause, payload, together } from './helpers'

const ports = vi.hoisted(() => ({ fake: 41242, front: 41977 }))
// The fake Stripe cannot show a checkout, so this file puts a small server in front of it that can.
vi.mock('stripe', async (original) => {
  const { default: Stripe } = await original<typeof import('stripe')>()
  class FrontStripe extends Stripe {
    constructor(key: string, config?: ConstructorParameters<typeof Stripe>[1]) {
      super(key, { ...config, host: '127.0.0.1', port: ports.front, protocol: 'http', maxNetworkRetries: 0 })
    }
  }
  return { default: FrontStripe, Stripe: FrontStripe }
})

/** Sessions that finished without the money arriving. */
const unpaid = new Set<string>()
/** Sessions that Stripe will not end although they are open. */
const stuck = new Set<string>()
/** Sessions for which Stripe's answer to ending them makes no sense. */
const garbled = new Set<string>()
const shipping = { name: 'Sam Buyer', address: { line1: '1 Main St', line2: null, city: 'Washington', state: 'DC', postal_code: '20001', country: 'US' } }
let front: Server | undefined
beforeAll(() => new Promise<void>((ready) => {
  front = createServer((request, response) => {
    const send = (code: number, body: object): void => { response.writeHead(code, { 'content-type': 'application/json' }).end(JSON.stringify(body)) }
    const id = request.method === 'GET' ? /\/sessions\/(\w+)$/.exec(request.url ?? '')?.[1] : undefined
    if (id) {
      if (fakeStripe.down) return send(500, { error: { type: 'api_error', message: 'Stripe is down' } })
      const session = fakeStripe.sessions.get(id)
      if (!session) return send(404, { error: { type: 'invalid_request_error', message: 'No such checkout.session' } })
      const complete = session.status === 'complete'
      return send(200, {
        id, object: 'checkout.session', status: session.status,
        payment_status: complete && !unpaid.has(id) ? 'paid' : 'unpaid',
        customer_details: complete ? { email: 'buyer@example.com' } : null,
        collected_information: complete ? { shipping_details: shipping } : null,
      })
    }
    const ending = /\/sessions\/(\w+)\/expire$/.exec(request.url ?? '')?.[1]
    if (ending && stuck.has(ending)) return send(400, { error: { type: 'invalid_request_error', message: 'Not now' } })
    if (ending && garbled.has(ending)) return send(200, { id: ending, object: 'checkout.session' })
    let text = ''
    request.on('data', (chunk) => (text += chunk)).on('end', () => {
      void fetch(`http://127.0.0.1:${ports.fake}${request.url}`, { method: request.method ?? 'POST', body: text }).then(async (answer) => send(answer.status, (await answer.json()) as object))
    })
  }).listen(ports.front, '127.0.0.1', ready)
}))
afterAll(() => { front?.close() })
// Orders that earlier tests left waiting are not this test's business.
beforeEach(async () => { await payload.db.drizzle.execute(sql`UPDATE orders SET status = 'expired' WHERE status = 'pending'`) })

const age = async (variant: string, minutes: number = env.CHECKOUT_MINUTES + 1): Promise<void> => {
  for (const { id } of await ordersOf(variant)) await payload.db.drizzle.execute(sql`UPDATE orders SET created_at = now() - make_interval(mins => ${minutes}::int) WHERE id = ${id}`)
}
/** A product with one item, bought, and the order made to look old. */
async function overdue(minutes?: number): Promise<{ id: string; reference: string; number: string }> {
  const { variant: { id } } = await makeProduct(1)
  const { reference } = await buy(id)
  await age(id, minutes)
  return { id, reference, number: (await ordersOf(id))[0]?.orderNumber ?? '' }
}
const statusOf = async (variant: string): Promise<string | undefined> => (await ordersOf(variant))[0]?.status
async function withLog<T>(job: () => Promise<T>): Promise<{ result: T; log: string }> {
  const lines: string[] = []
  const spies = (['info', 'warn', 'error'] as const).map((level) => vi.spyOn(payload.logger, level).mockImplementation((...parts: unknown[]) => { lines.push(`${level}: ${parts.map(String).join(' ')}`) }))
  try { return { result: await job(), log: lines.join('\n') } } finally { spies.forEach((spy) => spy.mockRestore()) }
}

test('an overdue checkout is ended and the item is for sale again, a younger one is left alone', async () => {
  const old = await overdue()
  const young = await overdue(env.CHECKOUT_MINUTES - 1)
  expect(await checkOrders(payload)).toBe(0)
  expect(fakeStripe.sessions.get(old.reference)?.status).toBe('expired')
  expect(await statusOf(old.id)).toBe('expired')
  expect(await leftOf(old.id)).toBe(1)
  expect(fakeStripe.sessions.get(young.reference)?.status).toBe('open')
  expect(await statusOf(young.id)).toBe('pending')
  expect(await leftOf(young.id)).toBe(0)
})

test('a payment whose message never came is recorded with its details', async () => {
  const { id, reference } = await overdue()
  pay(reference)
  expect(await checkOrders(payload)).toBe(0)
  expect((await ordersOf(id))[0]).toMatchObject({ status: 'paid', email: 'buyer@example.com', shipping: { name: 'Sam Buyer', line1: '1 Main St', postalCode: '20001', country: 'US' } })
  expect(await leftOf(id)).toBe(0)
})

test('a checkout that Stripe ended by itself, without the message arriving, is recorded as ended', async () => {
  const { id, reference } = await overdue()
  const session = fakeStripe.sessions.get(reference)
  if (session) session.status = 'expired'
  expect(await checkOrders(payload)).toBe(0)
  expect(await statusOf(id)).toBe('expired')
})

test('a checkout that is complete but not paid keeps its item and is logged', async () => {
  const { id, reference, number } = await overdue()
  pay(reference)
  unpaid.add(reference)
  const { result, log } = await withLog(() => checkOrders(payload))
  expect(result).toBe(0)
  expect(await statusOf(id)).toBe('pending')
  expect(await leftOf(id)).toBe(0)
  expect(log).toMatch(new RegExp(`warn: Order ${number}: .*not paid`))
})

test('a checkout that Stripe will not end, and says is open, is left and logged', async () => {
  const { id, reference, number } = await overdue()
  stuck.add(reference)
  const { result, log } = await withLog(() => checkOrders(payload))
  expect(result).toBe(1)
  expect(log).toMatch(new RegExp(`error: Order ${number}: .*still open`))
  expect(await statusOf(id)).toBe('pending')
  expect(await leftOf(id)).toBe(0)
})

test('an answer from Stripe that makes no sense releases nothing, and the next run tries again', async () => {
  const { id, reference, number } = await overdue()
  garbled.add(reference)
  const { result, log } = await withLog(() => checkOrders(payload))
  garbled.delete(reference)
  expect(result).toBe(1)
  expect(log).toMatch(new RegExp(`error: Order ${number}: .*ZodError at status`))
  expect(await statusOf(id)).toBe('pending')
  expect(await leftOf(id)).toBe(0)
  expect(await checkOrders(payload)).toBe(0)
  expect(await statusOf(id)).toBe('expired')
})

test('when Stripe cannot be reached nothing is released, and the next run tries again', async () => {
  const { id, number } = await overdue()
  fakeStripe.down = true
  try {
    const { result, log } = await withLog(() => checkOrders(payload))
    expect(result).toBe(1)
    expect(log).toMatch(new RegExp(`error: Order ${number}: .*StripeAPIError`))
  } finally { fakeStripe.down = false }
  expect(await statusOf(id)).toBe('pending')
  expect(await leftOf(id)).toBe(0)
  expect(await checkOrders(payload)).toBe(0)
  expect(await statusOf(id)).toBe('expired')
})

test('one order that cannot be checked does not stop the others', async () => {
  const unknown = await overdue(env.CHECKOUT_MINUTES + 30)
  const fine = await overdue()
  await payload.db.drizzle.execute(sql`UPDATE orders SET payment_reference = 'cs_test_unknown' WHERE payment_reference = ${unknown.reference}`)
  const { result, log } = await withLog(() => checkOrders(payload))
  expect(result).toBe(1)
  expect(log).toContain(`Order ${unknown.number}`)
  expect(await statusOf(unknown.id)).toBe('pending')
  expect(await statusOf(fine.id)).toBe('expired')
})

test('an order that cannot be saved counts as a failure and is tried again', async () => {
  const { id, reference } = await overdue()
  pay(reference)
  const { hooks } = payload.collections.orders.config
  hooks.beforeChange.push(() => { throw new Error('The disk is full') })
  try { expect(await checkOrders(payload)).toBe(1) } finally { hooks.beforeChange.pop() }
  expect(await statusOf(id)).toBe('pending')
  expect(await checkOrders(payload)).toBe(0)
  expect(await statusOf(id)).toBe('paid')
})

test('an order that never got a checkout is left as it is', async () => {
  const { id } = await overdue()
  await payload.db.drizzle.execute(sql`UPDATE orders SET payment_reference = NULL WHERE status = 'pending'`)
  expect(await checkOrders(payload)).toBe(0)
  expect(await statusOf(id)).toBe('pending')
  expect(await leftOf(id)).toBe(1)
})

test('an order with several lines releases all of them', async () => {
  // The collection may still allow one line only, so the limit is lifted here and the second line added by hand.
  for (const field of payload.collections.orders.config.fields) if ('name' in field && field.name === 'lines') Object.assign(field, { maxRows: undefined })
  const { id } = await overdue()
  const { variant: other } = await makeProduct(1)
  const [order] = await ordersOf(id)
  await payload.db.drizzle.execute(sql`INSERT INTO orders_lines (_order, _parent_id, id, variant_id, sku, title, variant_name, unit_price, quantity)
    SELECT 2, _parent_id, id || '-second', ${other.id}, sku, title, variant_name, unit_price, 1 FROM orders_lines WHERE _parent_id = ${order?.id}`)
  expect(await leftOf(other.id)).toBe(0)
  expect(await checkOrders(payload)).toBe(0)
  expect([await leftOf(id), await leftOf(other.id)]).toEqual([1, 1])
})

test('two runs at once end with every order right', async () => {
  const orders = []
  for (let i = 0; i < 8; i++) orders.push(await overdue())
  orders.forEach(({ reference }, i) => { if (i % 2) pay(reference) })
  expect(await together(2, () => checkOrders(payload))).toEqual([0, 0])
  for (const [i, { id }] of orders.entries()) expect(await statusOf(id)).toBe(i % 2 ? 'paid' : 'expired')
})

test('a run beside a real message and a shopper backing out always ends the way Stripe says', async () => {
  const seen = new Set<string>()
  for (let round = 0; round < 40; round++) {
    const { id, reference } = await overdue()
    const shopperPays = async (): Promise<void> => {
      await pause(Math.random() * 20)
      const paid = pay(reference)
      await together(3, () => deliver(paid ? PAID : EXPIRED, reference))
    }
    await Promise.all([checkOrders(payload), shopperPays(), backOut(reference), checkOrders(payload)])
    const paid = fakeStripe.sessions.get(reference)?.status === 'complete'
    expect(await statusOf(id)).toBe(paid ? 'paid' : 'expired')
    expect(await leftOf(id)).toBe(paid ? 0 : 1)
    seen.add(paid ? 'paid' : 'ended')
  }
  expect(seen.size).toBe(2)
})

// Runs in the child process before the store: Stripe's address leads to the server above, and nothing leaves this computer.
const redirect = `
import http from 'node:http'; import https from 'node:https'; import net from 'node:net'; import { syncBuiltinESMExports } from 'node:module'
https.request = (options, ...rest) => {
  if (options.host !== 'api.stripe.com') throw new Error('blocked')
  return http.request({ ...options, host: '127.0.0.1', port: ${ports.front}, agent: undefined }, ...rest)
}
const connect = net.Socket.prototype.connect
net.Socket.prototype.connect = function (...args) {
  const first = Array.isArray(args[0]) ? args[0][0] : args[0]
  const host = typeof first === 'object' ? first.host : args[1]
  if (typeof host === 'string' && !['127.0.0.1', 'localhost', '::1'].includes(host)) throw new Error('blocked: ' + host)
  return connect.apply(this, args)
}
syncBuiltinESMExports()
`
/** Runs the command a scheduler runs. */
const command = (extra: Record<string, string> = {}): Promise<{ code: number; output: string }> => new Promise((done) => {
  const environment = { ...process.env, ...testEnv, NODE_ENV: 'production' as const, NODE_OPTIONS: `--import data:text/javascript,${encodeURIComponent(redirect)}`, ...extra }
  execFile('npm', ['run', 'orders:check'], { env: environment, timeout: 90_000 }, (error, stdout, stderr) => done({ code: error ? Number(error.code ?? -1) : 0, output: stdout + stderr }))
})

test('the command ends overdue checkouts, says so and exits by itself', async () => {
  const paid = await overdue()
  const left = await overdue()
  pay(paid.reference)
  const run = await command()
  expect(run.output).toContain(`Order ${left.number}`)
  expect(run.output).toContain('2 overdue')
  expect(run.code).toBe(0)
  expect(await statusOf(paid.id)).toBe('paid')
  expect(await statusOf(left.id)).toBe('expired')
}, 120_000)

test('the command exits with an error when Stripe cannot say, or the database is away', async () => {
  const { id, number } = await overdue()
  fakeStripe.down = true
  try {
    const run = await command()
    expect(run.output).toContain(`Order ${number}`)
    expect(run.code).toBe(1)
  } finally { fakeStripe.down = false }
  expect(await statusOf(id)).toBe('pending')
  const away = await command({ DATABASE_URL: 'postgres://postgres:not-a-password@127.0.0.1:1/away_test' })
  expect(away.code).toBe(1)
  expect(away.output).not.toContain('not-a-password')
}, 180_000)

const knock = (authorization?: string): Promise<Response> => checkRoute(new Request('http://localhost:3000/orders-check', authorization === undefined ? {} : { headers: { authorization } }))
test('the address for hosts that can only call one settles overdue orders, for the caller who knows the secret', async () => {
  const { id } = await overdue()
  for (const wrong of [undefined, '', 'Bearer ', 'Bearer undefined', `Bearer ${testEnv.CRON_SECRET}x`, testEnv.CRON_SECRET]) {
    const refused = await knock(wrong)
    expect([wrong, refused.status, await refused.text()]).toEqual([wrong, 401, ''])
  }
  expect(await statusOf(id)).toBe('pending')
  const done = await knock(`Bearer ${testEnv.CRON_SECRET}`)
  expect([done.status, done.headers.get('cache-control'), await done.text()]).toEqual([200, 'no-store', ''])
  expect(await statusOf(id)).toBe('expired')
})
test('the address stays shut when no secret is set', async () => {
  const { id } = await overdue()
  const secret = env.CRON_SECRET
  env.CRON_SECRET = undefined
  try {
    for (const guess of [undefined, 'Bearer ', 'Bearer undefined']) expect((await knock(guess)).status).toBe(401)
  } finally { env.CRON_SECRET = secret }
  expect(await statusOf(id)).toBe('pending')
})
test('the address answers 500 when an order could not be settled, so the host shows a failed run', async () => {
  const { id } = await overdue()
  fakeStripe.down = true
  try { expect((await withLog(() => knock(`Bearer ${testEnv.CRON_SECRET}`))).result.status).toBe(500) } finally { fakeStripe.down = false }
  expect(await statusOf(id)).toBe('pending')
})
