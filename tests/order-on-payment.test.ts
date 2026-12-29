// The order number on Stripe's payment, so that a buyer can quote it and the owner can find the payment.
import { expect, test } from 'vitest'
import { fakeStripe } from './fake-stripe'
import { buy, makeProduct, ordersOf } from './helpers'

const paymentOf = (reference: string) => {
  const params = fakeStripe.sessions.get(reference)?.params ?? {}
  return { description: params['payment_intent_data[description]'], number: params['payment_intent_data[metadata][order_number]'] }
}

test('the payment names the order and what was bought', async () => {
  const { variant } = await makeProduct(5, { title: 'Blue Print' })
  const { reference } = await buy(variant.id, 2)
  const [order] = await ordersOf(variant.id)
  expect(paymentOf(reference)).toEqual({ description: `Order ${order?.orderNumber}: 2 x Blue Print`, number: order?.orderNumber })
})

test('a very long title is cut, and the order number stays', async () => {
  const { variant } = await makeProduct(1, { title: 'Long '.repeat(300) })
  const { reference } = await buy(variant.id)
  const [order] = await ordersOf(variant.id)
  const { description } = paymentOf(reference)
  expect(description).toHaveLength(500)
  expect(description).toContain(`Order ${order?.orderNumber}: 1 x Long`)
})

test('the cut never halves an emoji, which Stripe refuses', async () => {
  // One of the two titles puts the cut in the middle of an emoji, whatever the length of the text before it.
  for (const title of ['😀'.repeat(600), `a${'😀'.repeat(600)}`]) {
    const { variant } = await makeProduct(1, { title })
    const { description = '' } = paymentOf((await buy(variant.id)).reference)
    expect([...description]).toHaveLength(500)
    expect(description.endsWith('😀')).toBe(true)
  }
})
