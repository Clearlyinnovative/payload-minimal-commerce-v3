import { randomBytes, randomUUID } from 'node:crypto'
import { sql } from '@payloadcms/db-postgres'
import { expect, test } from 'vitest'
import { fakeStripe } from './fake-stripe'
import { buy, deliver, editVariant, EXPIRED, leftOf, makeProduct, ordersOf, pause, payload, together, variantNamed } from './helpers'

test('forty people buy the last item at once, and one gets it', async () => {
  for (let round = 0; round < 5; round++) {
    const { variant } = await makeProduct(1)
    const results = await together(40, () => buy(variant.id)) // more buyers than database connections
    expect(results.filter((r) => r.status === 200)).toHaveLength(1)
    expect(results.filter((r) => r.status === 409)).toHaveLength(39)
    expect(await leftOf(variant.id)).toBe(0)
  }
})
const sizes = [{ name: 'Size', values: ['A4', 'A3'] }]
test('forty people buy the last one of one variant while another variant keeps selling', async () => {
  for (let round = 0; round < 5; round++) {
    const { product, variant: last } = await makeProduct(1, { options: sizes })
    const other = await editVariant((await variantNamed(product.id, 'A3')).id, { totalStock: 10 })
    const [rush, steady] = await Promise.all([together(40, () => buy(last.id)), together(10, () => buy(other.id))])
    expect(rush.filter((r) => r.status === 200)).toHaveLength(1)
    expect(rush.filter((r) => r.status === 409)).toHaveLength(39)
    expect(steady.map((r) => r.status)).toEqual(Array(10).fill(200))
    expect([await leftOf(last.id), await leftOf(other.id)]).toEqual([0, 0])
  }
})
test('a buyer of one variant does not wait for a buyer of another', async () => {
  const { product, variant: busy } = await makeProduct(1, { options: sizes })
  const other = await editVariant((await variantNamed(product.id, 'A3')).id, { totalStock: 1 })
  let waiting: ReturnType<typeof buy> | undefined
  // Holding the variant's row makes its buyer stop halfway, with whatever that buyer has locked so far.
  await payload.db.drizzle.transaction(async (held) => {
    await held.execute(sql`SELECT id FROM variants WHERE id = ${busy.id} FOR UPDATE`)
    let done = false
    waiting = buy(busy.id).finally(() => { done = true })
    await pause(500)
    expect(done).toBe(false)
    expect((await Promise.race([buy(other.id), pause(5_000).then(() => undefined)]))?.status).toBe(200)
    expect(done).toBe(false)
  })
  expect((await waiting)?.status).toBe(200)
})
test('a price sent from the browser is ignored', async () => {
  const { variant } = await makeProduct(3)
  const { reference } = await buy(variant.id, 2, { price: 1, unitPrice: 1, total: 1, lines: [{ unitPrice: 1, quantity: 1 }] })
  expect(fakeStripe.sessions.get(reference)?.params).toMatchObject({ 'line_items[0][price_data][unit_amount]': '2500', 'line_items[0][quantity]': '2', 'line_items[0][price_data][product_data][name]': 'Print' })
  expect(await ordersOf(variant.id)).toMatchObject([{ lines: [{ variant: variant.id, unitPrice: 2500, quantity: 2 }], total: 5000, status: 'pending' }])
  expect(await leftOf(variant.id)).toBe(1)
})
test('an order keeps the SKU, names and price from the moment of sale', async () => {
  const { product } = await makeProduct(0, { options: [{ name: 'Size', values: ['A4', 'A3'] }, { name: 'Colour', values: ['Black'] }], price: 1200 })
  const sold = await editVariant((await variantNamed(product.id, 'A3 / Black')).id, { price: 3100, totalStock: 5 })
  const { reference } = await buy(sold.id, 2)
  expect(fakeStripe.sessions.get(reference)?.params).toMatchObject({ 'line_items[0][price_data][unit_amount]': '3100', 'line_items[0][price_data][product_data][name]': 'Print, A3 / Black' })
  const line = { variant: sold.id, sku: sold.sku, title: 'Print', variantName: 'A3 / Black', unitPrice: 3100, quantity: 2 }
  expect(await ordersOf(sold.id)).toMatchObject([{ lines: [line], total: 6200 }])
  await payload.update({ collection: 'products', id: product.id, data: { title: 'Renamed', newVariantPrice: 9900, options: [{ name: 'Size', values: ['A4'] }] } })
  await editVariant(sold.id, { sku: `NEW-${sold.id}`, price: 4000 })
  expect(await ordersOf(sold.id)).toMatchObject([{ lines: [line], total: 6200 }])
  expect(await leftOf(sold.id)).toBe(3)
})
test('every order has its own order number, which is what Stripe is given', async () => {
  const { variant } = await makeProduct(10)
  const references: string[] = []
  for (let i = 0; i < 10; i++) references.push((await buy(variant.id)).reference)
  const numbers = (await ordersOf(variant.id)).map((order) => order.orderNumber)
  for (const number of numbers) expect(number).toMatch(/^MC-[0-9A-HJKMNP-TV-Z]{8}$/)
  expect(new Set(numbers).size).toBe(10)
  expect(references.map((r) => fakeStripe.sessions.get(r)?.params['client_reference_id']).sort()).toEqual([...numbers].sort())
})
test('a bad request is refused', async () => {
  const { product, variant } = await makeProduct(20)
  for (const quantity of [0, -5, 1.5, 11, '1', null]) expect((await buy(variant.id, quantity)).status).toBe(400)
  for (const id of [undefined, null, '', 'abc', 12, `${variant.id}x`, "' OR 1=1 --", [variant.id]]) expect((await buy(id)).status).toBe(400)
  expect((await buy(undefined, 1, { product: product.id })).status).toBe(400)
  expect(await ordersOf(variant.id)).toHaveLength(0)
})
test('a hidden or missing product cannot be bought', async () => {
  const hidden = await makeProduct(5, { forSale: false })
  const off = await makeProduct(5)
  await editVariant(off.variant.id, { active: false })
  for (const id of [hidden.variant.id, off.variant.id, randomUUID(), off.product.id]) expect(await buy(id)).toMatchObject({ status: 409, error: 'sold-out' })
  for (const id of [hidden.variant.id, off.variant.id]) expect(await ordersOf(id)).toHaveLength(0)
})
test('if Stripe is down, the item goes back on sale', async () => {
  const { variant } = await makeProduct(1)
  fakeStripe.down = true
  try { expect((await buy(variant.id)).status).toBe(502) } finally { fakeStripe.down = false }
  expect(await leftOf(variant.id)).toBe(1)
  expect((await buy(variant.id)).status).toBe(200)
})
test('if the server stops before Stripe opens, the item comes back after five minutes', async () => {
  const { variant, sku } = await makeProduct(1)
  const line = { variant: variant.id, sku, title: 'Print', variantName: 'Default', unitPrice: 2500, quantity: 1 }
  const data = { orderNumber: `MC-${randomUUID().slice(0, 8).toUpperCase()}`, lines: [line], total: 2500, status: 'pending' as const }
  const stranded = await payload.create({ collection: 'orders', data: { ...data, returnCode: randomBytes(32).toString('hex') } })
  expect(await leftOf(variant.id)).toBe(0)
  await payload.db.updateOne({ collection: 'orders', id: stranded.id, data: { createdAt: new Date(Date.now() - 6 * 60_000).toISOString() } })
  expect(await ordersOf(variant.id)).toHaveLength(1) // still linked to the variant, so only its age can free it
  expect(await leftOf(variant.id)).toBe(1)
})
test('editing or restocking during a rush never loses a sale', async () => {
  for (let round = 0; round < 5; round++) {
    const { product, variant } = await makeProduct(5)
    const rush = together(40, async (i) => {
      if (i % 4 === 0) { await payload.update({ collection: 'products', id: product.id, data: { title: `Edit ${i}` } }); return null }
      if (i === 21) { await editVariant(variant.id, { totalStock: 10 }); return null }
      return buy(variant.id)
    })
    // Saves of the variant itself that don't mention the stock must not put the old stock back either.
    const [results] = await Promise.all([rush, together(10, () => editVariant(variant.id, { price: 2500 }))])
    const sold = results.filter((r) => r?.status === 200).length
    expect(sold).toBeLessThanOrEqual(10)
    expect(await leftOf(variant.id)).toBe(10 - sold)
  }
})
test('an expired checkout puts the item back once', async () => {
  const { variant } = await makeProduct(3)
  const { reference } = await buy(variant.id, 2)
  await together(5, () => deliver(EXPIRED, reference))
  expect(await leftOf(variant.id)).toBe(3)
  expect((await ordersOf(variant.id))[0]?.status).toBe('expired')
})
