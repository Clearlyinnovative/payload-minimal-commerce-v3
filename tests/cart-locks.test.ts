// Carts against the owner's work. A sale of several items locks several rows, so anything that changes several rows could
// wait for it while it waits for them. Postgres would end one of the two: a shopper gets an error, or a change is lost.
import { randomUUID } from 'node:crypto'
import { sql } from '@payloadcms/db-postgres'
import { expect, test } from 'vitest'
import { shareTurn, takeTurn } from '@/store/db'
import { lockForSale } from '@/store/stock'
import { buyCart, oneOfEach, productOf, stocked } from './cart-helpers'
import { deliver, editVariant, leftOf, makePhoto, ordersOf, PAID, pause, payload, together, variantsOf } from './helpers'

/** Runs a job while a transaction of its own is open, then rolls that back. */
async function inTransaction<T>(job: (req: { transactionID: string | number }) => Promise<T>): Promise<T> {
  const transactionID = await payload.db.beginTransaction()
  if (transactionID === null) throw new Error('no transaction')
  try { return await job({ transactionID }) } finally { await payload.db.rollbackTransaction(transactionID) }
}
const session = (req: { transactionID: string | number }) => payload.db.sessions![req.transactionID]!.db as typeof payload.db.drizzle
/** 'done' if the job ends soon, 'waiting' if something holds it back. */
const soon = (job: Promise<unknown>): Promise<'done' | 'waiting'> => Promise.race([job.then(() => 'done' as const), pause(1500).then(() => 'waiting' as const)])

test('buyers of different things do not wait for each other, and buyers of the same thing do', async () => {
  const [a, b, c] = (await stocked(5, 5, 5)) as [string, string, string]
  let same: Promise<unknown> = Promise.resolve()
  await inTransaction(async (req) => {
    // A sale of a and c that has its locks and has not finished.
    expect(await lockForSale(payload, req, [a, c])).toEqual(new Set([a, c]))
    expect(await soon(buyCart(oneOfEach(b)))).toBe('done')
    same = buyCart(oneOfEach(b, a))
    expect(await soon(same)).toBe('waiting')
  })
  await same
  expect(await Promise.all([leftOf(a), leftOf(b)])).toEqual([4, 3])
})

test('an edit of a product or variant waits for a sale in progress, and new sales wait for the edit', async () => {
  const [a, b] = (await stocked(5, 5)) as [string, string]
  let edit: Promise<unknown> = Promise.resolve()
  let later: Promise<unknown> = Promise.resolve()
  await inTransaction(async (req) => {
    await lockForSale(payload, req, [a])
    // The other variant's row is free: only the turn can hold this edit back.
    edit = editVariant(b, { totalStock: 6 })
    expect(await soon(edit)).toBe('waiting')
    // A new sale queues behind the edit, so a busy shop cannot keep the owner waiting for ever.
    later = buyCart(oneOfEach(a))
    expect(await soon(later)).toBe('waiting')
  })
  await Promise.all([edit, later])
  expect(await Promise.all([leftOf(a), leftOf(b)])).toEqual([4, 6])
})

test('a bulk edit of products or variants during a rush of carts fails nothing', async () => {
  const ids = await stocked(1000, 1000, 1000)
  const products = await Promise.all(ids.map(productOf))
  for (let round = 0; round < 10; round++) {
    const rush = together(15, (i) => buyCart(oneOfEach(...(i % 2 ? ids : ids.toReversed()))))
    const edits = [
      payload.update({ collection: 'products', where: { id: { in: products } }, data: { forSale: true }, depth: 0 }),
      payload.update({ collection: 'variants', where: { id: { in: ids } }, data: { totalStock: 1000 }, sort: '-createdAt', depth: 0 }),
    ]
    const [answers, saved] = await Promise.all([rush, Promise.all(edits)])
    expect(answers.map((answer) => answer.status)).toEqual(Array(15).fill(200))
    expect(saved.flatMap((result) => result.errors)).toEqual([])
  }
})

test('saving and restocking during a rush of carts loses neither a sale nor the restock', async () => {
  for (let round = 0; round < 5; round++) {
    const [a, b] = (await stocked(5, 100)) as [string, string]
    const product = await productOf(a)
    const [answers] = await Promise.all([
      together(20, (i) => buyCart(i % 2 ? oneOfEach(a, b) : oneOfEach(b, a))),
      editVariant(a, { totalStock: 10 }),
      payload.update({ collection: 'products', id: product, data: { title: 'Edited' } }),
    ])
    const sold = answers.filter((answer) => answer.status === 200).length
    for (const answer of answers) expect([200, 409]).toContain(answer.status)
    expect([await leftOf(a), await leftOf(b)]).toEqual([10 - sold, 100 - sold])
    expect((await variantsOf(product))[0]?.totalStock).toBe(10)
  }
})

test('deleting products and variants during a rush of carts either removes an unsold one or refuses a sold one', async () => {
  for (let round = 0; round < 5; round++) {
    const [a, b] = (await stocked(100, 100)) as [string, string]
    const [product, other] = [await productOf(a), await productOf(b)]
    // A second size, so that the variant can be deleted.
    await payload.update({ collection: 'products', id: other, data: { options: [{ name: 'Size', values: ['A4', 'A3'] }] } })
    const [first, second] = (await variantsOf(other)).filter((variant) => variant.active).map((variant) => variant.id) as [string, string]
    await Promise.all([first, second].map((id) => editVariant(id, { totalStock: 100 })))
    const gone = (job: Promise<unknown>) => job.then(() => 'deleted', (error: unknown) => (error instanceof Error ? error.message : 'unknown'))
    const [answers, ofProduct, ofVariant] = await Promise.all([
      together(15, (i) => buyCart(i % 2 ? oneOfEach(a, first) : oneOfEach(first, a))),
      gone(payload.delete({ collection: 'products', id: product })),
      gone(payload.delete({ collection: 'variants', id: second })),
    ])
    for (const answer of answers) expect([200, 409]).toContain(answer.status)
    expect(['deleted', 'This product has orders. Hide it instead.']).toContain(ofProduct)
    expect(ofVariant).toBe('deleted')
    const sold = answers.filter((answer) => answer.status === 200).length
    expect(sold).toBe(ofProduct === 'deleted' ? 0 : 15)
  }
})

// Saving an order writes its lines again, and Postgres then checks each line's variant.
test('an order with lines in the other order can be saved while a cart locks the same items', async () => {
  const [a, b] = (await stocked(5, 5)) as [string, string]
  let cart: Promise<unknown> = Promise.resolve()
  await inTransaction(async (req) => {
    const keep = (id: string) => session(req).execute(sql`SELECT id FROM variants WHERE id = ${id} FOR KEY SHARE`)
    await keep(b)
    cart = buyCart(oneOfEach(a, b))
    await pause(500)
    await keep(a)
  })
  expect(await cart).toMatchObject({ status: 200 })
})

test('an order can be saved while a change to its variants is in progress', async () => {
  const [a, b] = (await stocked(5, 5)) as [string, string]
  await buyCart(oneOfEach(b, a))
  const [order] = await ordersOf(a)
  let save: Promise<unknown> = Promise.resolve()
  await inTransaction(async (req) => {
    // What a bulk edit of the two variants does: their turn, then one row after the other.
    await takeTurn(payload, req, 'variants')
    const change = (id: string) => session(req).execute(sql`SELECT id FROM variants WHERE id = ${id} FOR UPDATE`)
    await change(a)
    save = payload.update({ collection: 'orders', id: order!.id, data: { shipped: true } })
    await pause(500)
    await change(b)
  })
  await expect(save).resolves.toMatchObject({ shipped: true })
})

test('payments and shipped ticks of carts during a rush of carts fail nothing', async () => {
  const ids = await stocked(1000, 1000, 1000)
  const backwards = ids.toReversed()
  for (let round = 0; round < 5; round++) {
    const made = await together(5, () => buyCart(oneOfEach(...backwards)))
    const [answers, paid] = await Promise.all([
      together(15, () => buyCart(oneOfEach(...ids))),
      Promise.all(made.map((sale) => deliver(PAID, sale.reference))),
      payload.update({ collection: 'orders', where: { 'lines.variant': { equals: ids[0]! } }, data: { shipped: true }, depth: 0 }),
    ])
    expect(answers.map((answer) => answer.status)).toEqual(Array(15).fill(200))
    expect(paid.map((response) => response.status)).toEqual(Array(5).fill(200))
  }
  expect((await ordersOf(ids[0]!)).filter((order) => order.status === 'paid')).toHaveLength(25)
})

test('deleting a photo waits for a sale in progress, whichever variant it reaches first', async () => {
  for (const reversed of [false, true]) {
    const [a, b] = (await stocked(5, 5)) as [string, string]
    const photo = await makePhoto(`${a}.png`)
    for (const id of [a, b]) await editVariant(id, { photo })
    const [first, second] = reversed ? [b, a] : [a, b]
    let removed: Promise<unknown> = Promise.resolve()
    await inTransaction(async (req) => {
      await shareTurn(payload, req, 'products')
      await shareTurn(payload, req, 'variants')
      const lock = (id: string) => session(req).execute(sql`SELECT id FROM variants WHERE id = ${id} FOR NO KEY UPDATE`)
      await lock(first)
      removed = payload.delete({ collection: 'media', id: photo })
      expect(await soon(removed)).toBe('waiting')
      await lock(second)
    })
    await removed
  }
})

test('a cart can be bought while a bulk edit locks the same products in another order', async () => {
  const [a, b] = (await stocked(5, 5)) as [string, string]
  const [first, second] = [await productOf(a), await productOf(b)].sort() as [string, string]
  let cart: Promise<unknown> = Promise.resolve()
  await inTransaction(async (req) => {
    // What a bulk edit of the two products does: their turn, then one row after the other.
    await takeTurn(payload, req, 'products')
    const change = (id: string) => session(req).execute(sql`SELECT id FROM products WHERE id = ${id} FOR NO KEY UPDATE`)
    await change(second)
    cart = buyCart(oneOfEach(a, b))
    await pause(500)
    await change(first)
  })
  expect(await cart).toMatchObject({ status: 200 })
})

test('a photo can be deleted while a product that uses it is being created', async () => {
  // Payload answers a failed query with its own error, so the reason is looked for in `cause` too.
  const deadlock = (error: unknown) => /deadlock/i.test(`${String(error)} ${error instanceof Error ? String(error.cause) : ''}`)
  for (let round = 0; round < 25; round++) {
    const photo = await makePhoto(`${randomUUID()}.png`)
    const results = await Promise.allSettled([
      payload.create({ collection: 'products', depth: 0, data: { title: 'New', slug: randomUUID(), newVariantPrice: 1000, photos: [photo] } }),
      pause(round % 8).then(() => payload.delete({ collection: 'media', id: photo })),
    ])
    expect(results.flatMap((result) => (result.status === 'rejected' && deadlock(result.reason) ? [String(result.reason)] : []))).toEqual([])
  }
})
