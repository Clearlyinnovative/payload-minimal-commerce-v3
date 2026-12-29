// Buying a cart: every line is held or none, and every way out releases every line or keeps every line sold.
import { randomUUID } from 'node:crypto'
import { expect, test } from 'vitest'
import { POST as leaveRoute } from '@/app/(shop)/cancel/route'
import { checkOrders } from '@/store/buy'
import { MAX_ITEMS } from '@/store/schemas'
import { buyCart, oneOfEach, send, stocked } from './cart-helpers'
import { fakeStripe } from './fake-stripe'
import { backOut, deliver, editVariant, EXPIRED, leftOf, makeProduct, ordersOf, PAID, payload, together } from './helpers'

const left = (ids: string[]) => Promise.all(ids.map(leftOf))
const orderCount = async (): Promise<number> => (await payload.count({ collection: 'orders' })).totalDocs

test('one order holds every line, in the order of the cart, and Stripe shows every line', async () => {
  const [a, b] = (await stocked(5, 5)) as [string, string]
  const answer = await buyCart([{ variant: b, quantity: 3 }, { variant: a, quantity: 2 }])
  expect(answer.status).toBe(200)
  expect(answer.returnCode).toMatch(/^[0-9a-f]{64}$/)
  expect(await left([a, b])).toEqual([3, 2])
  expect(await ordersOf(a)).toMatchObject([{ status: 'pending', total: 2 * 1000 + 3 * 1100, lines: [{ variant: b, unitPrice: 1100, quantity: 3 }, { variant: a, unitPrice: 1000, quantity: 2 }] }])
  expect(fakeStripe.sessions.get(answer.reference)?.params).toMatchObject({
    'line_items[0][price_data][unit_amount]': '1100', 'line_items[0][quantity]': '3', 'line_items[0][price_data][product_data][name]': 'Print 1',
    'line_items[1][price_data][unit_amount]': '1000', 'line_items[1][quantity]': '2',
  })
})

test('never takes a price, a total, a title or a status from the browser', async () => {
  const [a] = (await stocked(5)) as [string]
  const answer = await send({ lines: [{ variant: a, quantity: 2, price: 1, unitPrice: 1, title: 'Free' }], total: 1, status: 'paid', currency: 'jpy' })
  expect(answer.status).toBe(200)
  expect(await ordersOf(a)).toMatchObject([{ status: 'pending', total: 2000, lines: [{ title: 'Print 0', unitPrice: 1000, quantity: 2 }] }])
  expect(fakeStripe.sessions.get(answer.reference)?.params).toMatchObject({ 'line_items[0][price_data][unit_amount]': '1000', 'line_items[0][price_data][currency]': 'usd' })
})

test('holds nothing and makes no order when something ran out, and names each with what is left', async () => {
  const [a, b, c, off] = (await stocked(5, 2, 0, 5)) as [string, string, string, string]
  await editVariant(off, { active: false })
  const hidden = (await makeProduct(5, { forSale: false })).variant.id
  const missing = randomUUID()
  const [orders, sessions] = [await orderCount(), fakeStripe.sessions.size]
  const answer = await buyCart([{ variant: a, quantity: 1 }, { variant: b, quantity: 3 }, ...oneOfEach(c, off, hidden, missing)])
  expect(answer).toMatchObject({ status: 409, error: 'sold-out' })
  // Hidden, switched off and unknown all read "none left", so the answer tells an outsider nothing more.
  expect(answer.short).toEqual([{ variant: b, left: 2 }, ...[c, off, hidden, missing].map((variant) => ({ variant, left: 0 }))])
  expect(await left([a, b, c])).toEqual([5, 2, 0])
  expect([await orderCount(), fakeStripe.sessions.size]).toEqual([orders, sessions])
})

test('a single purchase is a cart of one line', async () => {
  const [a, b] = (await stocked(2, 5)) as [string, string]
  expect(await send({ variant: a, quantity: 3 })).toMatchObject({ status: 409, error: 'sold-out', short: [{ variant: a, left: 2 }] })
  // With both shapes in one body, the single one counts.
  expect((await send({ variant: a, quantity: 1, lines: oneOfEach(b) })).status).toBe(200)
  expect(await left([a, b])).toEqual([1, 5])
})

test('the same variant twice is refused, also written in capitals', async () => {
  const [a] = (await stocked(1)) as [string]
  for (const lines of [oneOfEach(a, a), oneOfEach(a, a.toUpperCase())]) expect((await buyCart(lines)).status).toBe(400)
  expect(await ordersOf(a)).toHaveLength(0)
  expect((await buyCart(oneOfEach(a.toUpperCase()))).status).toBe(200)
  expect(await leftOf(a)).toBe(0)
})

test(`a cart holds up to ${MAX_ITEMS} different items, 10 of each`, async () => {
  expect(MAX_ITEMS).toBe(20)
  const ids = await stocked(...Array<number>(MAX_ITEMS).fill(10))
  const answer = await buyCart(ids.map((variant) => ({ variant, quantity: 10 })))
  expect(answer.status).toBe(200)
  expect(await left(ids)).toEqual(Array(MAX_ITEMS).fill(0))
  expect((await ordersOf(ids[0]!))[0]?.lines).toHaveLength(MAX_ITEMS)
  expect(fakeStripe.sessions.get(answer.reference)?.params[`line_items[${MAX_ITEMS - 1}][quantity]`]).toBe('10')
})

test('an empty or too long cart and a bad line are refused, and hold nothing', async () => {
  const [a] = (await stocked(20)) as [string]
  const tooMany = oneOfEach(a, ...Array.from({ length: MAX_ITEMS }, () => randomUUID()))
  const bad = [[], tooMany, [{ variant: a, quantity: 0 }], [{ variant: a, quantity: 11 }], [{ variant: a, quantity: 1.5 }], [{ variant: 'abc', quantity: 1 }], [{ variant: a }], [...oneOfEach(a), null]]
  for (const lines of bad) expect((await send({ lines })).status).toBe(400)
  for (const body of [null, {}, { lines: 'all' }, { lines: { variant: a, quantity: 1 } }]) expect((await send(body)).status).toBe(400)
  expect(await leftOf(a)).toBe(20)
  expect(await ordersOf(a)).toHaveLength(0)
})

/** A cart of three items with one of each in stock, at Stripe. */
async function held() {
  const ids = await stocked(1, 1, 1)
  const answer = await buyCart(oneOfEach(...ids))
  expect(answer.status).toBe(200)
  expect(await left(ids)).toEqual([0, 0, 0])
  return { ids, ...answer }
}

test("Stripe's back arrow releases every line and returns to the cart", async () => {
  const { ids, reference } = await held()
  const response = await backOut(reference)
  expect([response.status, response.headers.get('location')]).toEqual([303, 'http://localhost:3000/cart'])
  expect(await left(ids)).toEqual([1, 1, 1])
})

test("the browser's Back button releases every line", async () => {
  const { ids, returnCode } = await held()
  const response = await leaveRoute(new Request('http://localhost:3000/cancel', { method: 'POST', body: JSON.stringify({ returnCode }) }))
  expect(await response.json()).toEqual({ ended: true })
  expect(await left(ids)).toEqual([1, 1, 1])
})

test('an expired checkout releases every line', async () => {
  const { ids, reference } = await held()
  await deliver(EXPIRED, reference)
  expect(await left(ids)).toEqual([1, 1, 1])
})

test('orders:check releases every line of an overdue cart', async () => {
  const { ids } = await held()
  const [order] = await ordersOf(ids[0]!)
  await payload.db.updateOne({ collection: 'orders', id: order!.id, data: { createdAt: new Date(Date.now() - 60 * 60_000).toISOString() } })
  await checkOrders(payload)
  expect(await left(ids)).toEqual([1, 1, 1])
})

test('if Stripe is down, every line goes back on sale', async () => {
  const ids = await stocked(1, 1)
  fakeStripe.down = true
  try { expect(await buyCart(oneOfEach(...ids))).toMatchObject({ status: 502, error: 'checkout-failed' }) } finally { fakeStripe.down = false }
  expect(await left(ids)).toEqual([1, 1])
})

test('a paid cart stays sold on every line', async () => {
  const { ids, reference } = await held()
  await deliver(PAID, reference)
  await deliver(EXPIRED, reference)
  expect(await left(ids)).toEqual([0, 0, 0])
  expect((await ordersOf(ids[2]!))[0]).toMatchObject({ status: 'paid', lines: [{}, {}, {}] })
})

test('two items wanted in opposite order by forty shoppers go to one of them, and nobody gets an error', async () => {
  for (let round = 0; round < 5; round++) {
    const [a, b] = (await stocked(1, 1)) as [string, string]
    const answers = await together(40, (i) => buyCart(i % 2 ? oneOfEach(a, b) : oneOfEach(b, a)))
    expect(answers.map((answer) => answer.status).sort()).toEqual([200, ...Array<number>(39).fill(409)])
    expect(await left([a, b])).toEqual([0, 0])
    expect(await ordersOf(a)).toHaveLength(1)
  }
})

test('carts that share items in a ring all succeed when there is enough', async () => {
  const [a, b, c] = (await stocked(100, 100, 100)) as [string, string, string]
  const ring = [oneOfEach(a, b), oneOfEach(b, c), oneOfEach(c, a)]
  const answers = await together(30, (i) => buyCart(ring[i % 3]!))
  expect(answers.map((answer) => answer.status)).toEqual(Array(30).fill(200))
  expect(await left([a, b, c])).toEqual([80, 80, 80])
})

test('carts and single purchases of the same items never sell more than there is', async () => {
  for (let round = 0; round < 5; round++) {
    const [a, b] = (await stocked(6, 6)) as [string, string]
    const answers = await together(30, (i) => (i % 3 === 0 ? buyCart(oneOfEach(b, a)) : send({ variant: i % 3 === 1 ? a : b, quantity: 1 })))
    for (const answer of answers) expect([200, 409]).toContain(answer.status)
    const sold = async (id: string): Promise<number> => (await ordersOf(id)).length
    expect([await sold(a), await sold(b)]).toEqual([6, 6])
    expect(await left([a, b])).toEqual([0, 0])
  }
})
