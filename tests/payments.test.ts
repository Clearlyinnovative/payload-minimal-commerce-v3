import { expect, test } from 'vitest'
import { adminHeader, api, buy, deliver, EXPIRED, leftOf, makeProduct, ordersOf, PAID, payload, together } from './helpers'

test('five copies of a payment message make one paid order, with its address', async () => {
  const { variant: { id } } = await makeProduct(2)
  const { reference } = await buy(id)
  const answers = await together(5, () => deliver(PAID, reference))
  expect(answers.map((a) => a.status)).toEqual([200, 200, 200, 200, 200])
  expect(await ordersOf(id)).toMatchObject([{ status: 'paid', total: 2500, email: 'buyer@example.com', shipping: { name: 'Sam Buyer', line1: '1 Main St', postalCode: '20001', country: 'US' } }])
  expect(await leftOf(id)).toBe(1)
})
test('a fake payment message is refused', async () => {
  const { variant: { id } } = await makeProduct(1)
  const { reference } = await buy(id)
  expect((await deliver(PAID, reference, {}, 'whsec_wrong')).status).toBe(400)
  expect((await ordersOf(id))[0]?.status).toBe('pending')
})
test('a late expiry cannot undo a paid order', async () => {
  const { variant: { id } } = await makeProduct(1)
  const { reference } = await buy(id)
  await deliver(PAID, reference)
  expect((await deliver(EXPIRED, reference)).status).toBe(200)
  expect((await ordersOf(id))[0]?.status).toBe('paid')
})
test('a checkout that finished without payment stays pending', async () => {
  const { variant: { id } } = await makeProduct(1)
  const { reference } = await buy(id)
  expect((await deliver(PAID, reference, { payment_status: 'unpaid' })).status).toBe(200)
  expect((await ordersOf(id))[0]?.status).toBe('pending')
})
test("a message about another app's checkout changes nothing", async () => {
  const { variant: { id } } = await makeProduct(1)
  await buy(id)
  const [order] = await ordersOf(id)
  expect(order?.orderNumber).toBeDefined()
  // Same Stripe account, same order number, different store: for example a laptop and the live demo.
  expect((await deliver(PAID, 'cs_test_other_app', { client_reference_id: order?.orderNumber })).status).toBe(200)
  expect((await ordersOf(id))[0]?.status).toBe('pending')
})
test('if a paid order cannot be saved, Stripe is asked to try again', async () => {
  const { variant: { id } } = await makeProduct(1)
  const { reference } = await buy(id)
  const { hooks } = payload.collections.orders.config
  hooks.beforeChange.push(() => { throw new Error('The disk is full') })
  try { expect((await deliver(PAID, reference)).status).toBe(500) } finally { hooks.beforeChange.pop() }
  expect((await deliver(PAID, reference)).status).toBe(200)
  expect((await ordersOf(id))[0]?.status).toBe('paid')
})
test('saving an order in the admin while its payment arrives never loses the payment', async () => {
  const admin = await adminHeader()
  for (let round = 0; round < 25; round++) {
    const { variant: { id } } = await makeProduct(1)
    const { reference } = await buy(id)
    const [order] = await ordersOf(id)
    const ship = (): Promise<unknown> => api('PATCH', `orders/${order?.id}`, { shipped: true }, admin)
    await Promise.all([ship(), deliver(PAID, reference), ship()])
    expect((await ordersOf(id))[0]).toMatchObject({ status: 'paid', shipped: true })
  }
})
test('a payment is recorded even if the order was already marked expired', async () => {
  const { variant: { id } } = await makeProduct(1)
  const { reference } = await buy(id)
  await deliver(EXPIRED, reference)
  await deliver(PAID, reference)
  expect((await ordersOf(id))[0]?.status).toBe('paid')
})
test('a signed message that cannot be read is not swallowed', async () => {
  const { variant: { id } } = await makeProduct(1)
  const { reference } = await buy(id)
  expect((await deliver(PAID, reference, { collected_information: { shipping_details: 'nonsense' } })).status).toBe(500)
  expect((await ordersOf(id))[0]?.status).toBe('pending')
})
