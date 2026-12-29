import { expect, test } from 'vitest'
import { fakeStripe, pay } from './fake-stripe'
import { backOut, buy, cancelWith, deliver, editVariant, EXPIRED, leftOf, makeProduct, ordersOf, PAID, pause, together, variantNamed } from './helpers'

test('a shopper who backs out can buy the last item again right away', async () => {
  const { product: { slug }, variant: { id } } = await makeProduct(1)
  const { reference } = await buy(id)
  const response = await backOut(reference)
  expect(response.status).toBe(303)
  expect(response.headers.get('cache-control')).toBe('no-store')
  expect(response.headers.get('location')).toBe(`http://localhost:3000/products/${slug}`)
  expect(fakeStripe.sessions.get(reference)?.status).toBe('expired')
  expect((await buy(id)).status).toBe(200)
})
test('backing out of a variant leads back to that variant', async () => {
  const { product } = await makeProduct(0, { options: [{ name: 'Size', values: ['A4', 'A3'] }] })
  const variant = await editVariant((await variantNamed(product.id, 'A3')).id, { totalStock: 1 })
  const { reference } = await buy(variant.id)
  expect((await backOut(reference)).headers.get('location')).toBe(`http://localhost:3000/products/${product.slug}?variant=${variant.sku}`)
  expect(await leftOf(variant.id)).toBe(1)
})
test('a wrong or missing return code changes nothing', async () => {
  const { variant: { id } } = await makeProduct(1)
  await buy(id)
  const [order] = await ordersOf(id)
  for (const code of ['', 'x', String(order?.id), String(order?.orderNumber), 'a'.repeat(64), "' OR 1=1 --"]) expect((await cancelWith(code)).headers.get('location')).toBe('http://localhost:3000')
  expect((await ordersOf(id))[0]?.status).toBe('pending')
})
test('the return link of a paid order changes nothing, even before the payment message arrives', async () => {
  const { variant: { id } } = await makeProduct(1)
  const { reference } = await buy(id)
  pay(reference)
  await backOut(reference)
  expect((await ordersOf(id))[0]?.status).toBe('pending')
  await deliver(PAID, reference)
  await backOut(reference)
  expect((await ordersOf(id))[0]?.status).toBe('paid')
})
test('if Stripe is down, backing out keeps the item held', async () => {
  const { variant: { id } } = await makeProduct(1)
  const { reference } = await buy(id)
  fakeStripe.down = true
  try { expect((await backOut(reference)).status).toBe(303) } finally { fakeStripe.down = false }
  expect(await leftOf(id)).toBe(0)
})
test('cancelling, expiring and paying at once always ends the way Stripe says', async () => {
  const seen = new Set<string>()
  for (let round = 0; round < 40; round++) {
    const { variant: { id } } = await makeProduct(1)
    const { reference } = await buy(id)
    const shopperPays = async (): Promise<void> => {
      await pause(Math.random() * 20)
      const paid = pay(reference)
      await together(3, () => deliver(paid ? PAID : EXPIRED, reference))
    }
    await Promise.all([backOut(reference), shopperPays(), backOut(reference)])
    const paid = fakeStripe.sessions.get(reference)?.status === 'complete'
    expect((await ordersOf(id))[0]?.status).toBe(paid ? 'paid' : 'expired')
    expect(await leftOf(id)).toBe(paid ? 0 : 1)
    seen.add(paid ? 'paid' : 'cancelled')
  }
  expect(seen.size).toBe(2) // both outcomes happened, so the race was real
})
