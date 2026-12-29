import { randomBytes, randomUUID } from 'node:crypto'
import { expect, test } from 'vitest'
import type { Order } from '@/payload-types'
import { openCheckout } from '@/store/payments'
import { adminHeader, api, backOut, deliver, editVariant, EXPIRED, leftOf, makeProduct, ordersOf, PAID, payload } from './helpers'
import { fakeStripe } from './fake-stripe'

/** A pending order for 2 of one product and 3 of another, with 5 of each in stock, and its open checkout. */
async function orderOfTwo() {
  const made = [await makeProduct(5, { price: 1800 }), await makeProduct(5, { price: 2600 })]
  const lines = made.map(({ variant, sku }, i): Order['lines'][number] => ({ variant: variant.id, sku, title: `Print ${i}`, variantName: 'Default', unitPrice: variant.price, quantity: i + 2 }))
  const returnCode = randomBytes(32).toString('hex')
  const data = { orderNumber: `MC-${randomUUID().slice(0, 8).toUpperCase()}`, lines, total: 2 * 1800 + 3 * 2600, status: 'pending' as const, returnCode }
  const order = await payload.create({ collection: 'orders', depth: 0, data })
  const { reference } = await openCheckout(order, returnCode)
  await payload.update({ collection: 'orders', id: order.id, data: { paymentReference: reference } })
  return { products: made.map(({ product }) => product.id), ids: made.map(({ variant }) => variant.id), reference }
}
const left = (ids: string[]) => Promise.all(ids.map(leftOf))

test('an order can have several lines, and each one holds its own stock', async () => {
  const { ids, reference } = await orderOfTwo()
  expect(await left(ids)).toEqual([3, 2])
  const { params } = fakeStripe.sessions.get(reference)!
  expect([params['line_items[0][price_data][unit_amount]'], params['line_items[0][quantity]']]).toEqual(['1800', '2'])
  expect([params['line_items[1][price_data][unit_amount]'], params['line_items[1][quantity]']]).toEqual(['2600', '3'])
  expect((await deliver(PAID, reference)).status).toBe(200)
  await editVariant(ids[1]!, { price: 9900, sku: `NEW-${randomUUID().slice(0, 8)}` })
  const [order] = await ordersOf(ids[1]!)
  expect(order).toMatchObject({ status: 'paid', total: 11400, lines: [{ unitPrice: 1800, quantity: 2 }, { unitPrice: 2600, quantity: 3 }] })
  expect(await left(ids)).toEqual([3, 2])
})
test('ending the checkout puts every line back on sale', async () => {
  const back = await orderOfTwo()
  expect((await backOut(back.reference)).status).toBe(303)
  expect(await left(back.ids)).toEqual([5, 5])
  const late = await orderOfTwo()
  expect((await deliver(EXPIRED, late.reference)).status).toBe(200)
  expect(await left(late.ids)).toEqual([5, 5])
})
test('nothing on any line of an order can be deleted', async () => {
  const { products, ids } = await orderOfTwo()
  const admin = await adminHeader()
  for (const path of [...products.map((id) => `products/${id}`), ...ids.map((id) => `variants/${id}`)]) expect((await api('DELETE', path, undefined, admin)).status).toBe(409)
})
test('an order needs at least one line', async () => {
  const data = { orderNumber: `MC-${randomUUID().slice(0, 8).toUpperCase()}`, lines: [], total: 0, status: 'pending' as const, returnCode: randomBytes(32).toString('hex') }
  await expect(payload.create({ collection: 'orders', data })).rejects.toThrow()
})
