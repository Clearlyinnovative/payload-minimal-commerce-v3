// Promises of the store that no other test holds it to: what gets logged, what the API refuses, and clean-up.
import { sql } from '@payloadcms/db-postgres'
import { expect, test, vi } from 'vitest'
import { errorKind } from '@/store/buy'
import { fakeStripe } from './fake-stripe'
import { adminHeader, api, buy, deliver, leftOf, makePhoto, makeProduct, ordersOf, PAID, payload } from './helpers'

/** Runs a job and returns everything it logged. */
async function logged(job: () => Promise<unknown>): Promise<{ error: string; warn: string; all: string }> {
  const lines: { level: string; line: string }[] = []
  const keep = (level: string) => (...parts: unknown[]): void => { lines.push({ level, line: `${parts.map(String).join(' ')} ${JSON.stringify(parts)}` }) }
  const spies = [
    ...(['info', 'warn', 'error'] as const).map((level) => vi.spyOn(payload.logger, level).mockImplementation(keep(level))),
    ...(['log', 'warn', 'error'] as const).map((level) => vi.spyOn(console, level).mockImplementation(keep(level))),
  ]
  try { await job() } finally { spies.forEach((spy) => spy.mockRestore()) }
  const of = (level: string): string => lines.filter((each) => each.level === level).map((each) => each.line).join('\n')
  return { error: of('error'), warn: of('warn'), all: lines.map((each) => each.line).join('\n') }
}
const db = (): typeof payload.db.drizzle => payload.db.drizzle
const address = { line1: '1 Main St', city: 'Washington', state: 'DC', postal_code: '20001', country: 'US' }

test('a payment without an address, a name or an email is recorded, and logged once', async () => {
  const cases: [object, RegExp][] = [
    [{ customer_details: null }, /without email\./],
    [{ collected_information: { shipping_details: { address } } }, /without name\./],
    [{ collected_information: { shipping_details: { name: 'Sam Buyer', address: { ...address, line1: null } } } }, /without address line\./],
    // The shape of an older API version: the address is not where the store reads it.
    [{ collected_information: undefined, shipping_details: { name: 'Sam Buyer', address } }, /without name, address line\./],
  ]
  for (const [extra, missing] of cases) {
    const { variant: { id } } = await makeProduct(1)
    const { reference } = await buy(id)
    const first = await logged(async () => expect((await deliver(PAID, reference, extra)).status).toBe(200))
    const [order] = await ordersOf(id)
    expect(order?.status).toBe('paid')
    expect(first.error).toContain(order?.orderNumber)
    expect(first.error).toMatch(missing)
    expect(first.all).not.toMatch(/buyer@example\.com|Sam Buyer|Main St/)
    expect((await logged(() => deliver(PAID, reference, extra))).error).toBe('')
  }
})

test('a complete payment logs no error', async () => {
  const { variant: { id } } = await makeProduct(1)
  const { reference } = await buy(id)
  expect((await logged(() => deliver(PAID, reference))).error).toBe('')
})

test('a checkout that finished without payment is logged with its order number', async () => {
  const { variant: { id } } = await makeProduct(1)
  const { reference } = await buy(id)
  const { warn } = await logged(() => deliver(PAID, reference, { payment_status: 'unpaid' }))
  const [order] = await ordersOf(id)
  expect(order?.status).toBe('pending')
  expect(warn).toContain(order?.orderNumber)
  expect(warn).toContain('not paid')
})

test('a failing query is logged with its class, code and stack, and without its parameters', async () => {
  // The second line of the value looks like a line of a stack.
  for (const secret of ['buyer@example.com', 'x\n    at buyer@example.com (/home/buyer.js:1:1)']) {
    const error: unknown = await db().execute(sql`SELECT ${secret}::int`).then(() => null, (thrown: unknown) => thrown)
    expect(String(error)).toContain('buyer@example.com')
    const line = errorKind(error)
    expect(line).toMatch(/^DrizzleQueryError 22P02\n\s+at /)
    expect(line).toContain('store-guarantees.test.ts')
    expect(line).not.toMatch(/buyer|SELECT|params/)
  }
})

test('a database failure while buying logs no return code', async () => {
  const { variant: { id } } = await makeProduct(1)
  await db().execute(sql.raw(`CREATE FUNCTION refuse_order() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'refused % %', NEW.return_code, 'buyer@example.com'; END $$`))
  await db().execute(sql.raw('CREATE TRIGGER refuse_order BEFORE INSERT ON orders FOR EACH ROW EXECUTE FUNCTION refuse_order()'))
  try {
    const { error, all } = await logged(async () => expect((await buy(id)).status).toBe(500))
    expect(error).toContain('A sale failed before it had an order: DrizzleQueryError P0001')
    expect(error).toMatch(/\n\s+at /)
    expect(all).not.toMatch(/[0-9a-f]{64}|buyer|params|insert into/i)
  } finally {
    await db().execute(sql.raw('DROP TRIGGER refuse_order ON orders'))
    await db().execute(sql.raw('DROP FUNCTION refuse_order()'))
  }
})

test('any other error keeps its class, code and stack, but not its message', () => {
  class DiskError extends Error {}
  const line = errorKind(Object.assign(new DiskError('no room for buyer@example.com'), { code: 'ENOSPC' }))
  expect(line).toMatch(/^DiskError ENOSPC\n\s+at /)
  expect(line).not.toContain('buyer')
  // A message that was changed after the stack was taken: the old one is still at the top of the stack.
  const changed = new Error('about buyer@example.com')
  void changed.stack
  changed.message = 'short'
  expect(errorKind(changed)).not.toContain('buyer')
  expect(errorKind('buyer@example.com')).toBe('unknown error')
})

test('a Stripe error is named by its codes', async () => {
  const { variant: { id } } = await makeProduct(1)
  fakeStripe.down = true
  try {
    const { error } = await logged(() => buy(id))
    expect(error).toContain('the checkout did not open: StripeAPIError')
  } finally { fakeStripe.down = false }
})

test('a checkout that cannot be saved on its order is ended, so nothing payable is left behind', async () => {
  const { variant: { id } } = await makeProduct(1)
  const { hooks } = payload.collections.orders.config
  const before = new Set(fakeStripe.sessions.keys())
  hooks.beforeChange.push(({ data }) => {
    if (data['paymentReference']) throw new Error('The disk is full')
    return data
  })
  try { expect((await buy(id)).status).toBe(502) } finally { hooks.beforeChange.pop() }
  const opened = [...fakeStripe.sessions].filter(([reference]) => !before.has(reference))
  expect(opened.map(([, session]) => session.status)).toEqual(['expired'])
  expect((await ordersOf(id))[0]?.status).toBe('expired')
  expect(await leftOf(id)).toBe(1)
})

test('nobody writes anything through the API without signing in', async () => {
  await adminHeader()
  const { product, variant } = await makeProduct(3)
  await buy(variant.id)
  const [order] = await ordersOf(variant.id)
  const snapshot = async (): Promise<string> =>
    JSON.stringify(await Promise.all((['products', 'variants', 'orders', 'media', 'admins'] as const).map((collection) => payload.find({ collection, sort: 'id', limit: 0, depth: 0 }))))
  const photo = await makePhoto()
  const before = await snapshot()
  const ids = { products: product.id, variants: variant.id, orders: order?.id, media: photo, admins: (await payload.find({ collection: 'admins', limit: 1 })).docs[0]?.id }
  const body = { title: 'Taken', slug: 'taken', newVariantPrice: 100, price: 100, totalStock: 9, status: 'paid', shipped: true, forSale: false, alt: 'x', email: 'intruder@example.com', password: 'long-enough-password' }
  for (const [collection, id] of Object.entries(ids)) {
    const calls = [['POST', collection], ['PATCH', `${collection}/${id}`], ['DELETE', `${collection}/${id}`], ['PATCH', `${collection}?where[id][exists]=true`], ['DELETE', `${collection}?where[id][exists]=true`]] as const
    for (const [method, path] of calls) {
      const { status } = await api(method, path, body)
      expect([method, path, status >= 400 && status < 500]).toEqual([method, path, true])
    }
  }
  expect((await api('POST', 'admins/first-register', body)).status).toBe(403)
  expect(await snapshot()).toBe(before)
})

test('the return code cannot be read, searched or selected through the API', async () => {
  const admin = await adminHeader()
  const { variant } = await makeProduct(1)
  await buy(variant.id)
  const [order] = await ordersOf(variant.id)
  const [row] = (await db().execute(sql`SELECT return_code FROM orders WHERE id = ${order?.id}`)).rows
  const code = String(row?.['return_code'])
  expect(code).toMatch(/^[0-9a-f]{64}$/)
  for (const who of ['', admin]) {
    for (const query of ['', '?select[returnCode]=true', '?sort=returnCode', `?where[returnCode][equals]=${code}`, '?where[returnCode][like]=a', '?depth=3&limit=0']) {
      const seen = await api('GET', `orders${query}`, undefined, who)
      expect(JSON.stringify(seen.body)).not.toContain(code)
      if (!who) expect(seen.status).toBe(403)
      else if (query.includes('where')) expect([query, seen.status]).toEqual([query, 400])
    }
    const one = await api('GET', `orders/${order?.id}?select[returnCode]=true`, undefined, who)
    expect(JSON.stringify(one.body)).not.toContain(code)
  }
})
