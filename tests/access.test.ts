import { randomUUID } from 'node:crypto'
import { beforeAll, expect, test } from 'vitest'
import { findProduct, listProducts } from '@/store/products'
import { adminHeader, api, buy, editVariant, makeProduct, ordersOf, pause, payload, variantNamed, variantsOf } from './helpers'

let admin = ''
beforeAll(async () => { admin = await adminHeader() })

test('hidden products are private, on the pages and in the API', async () => {
  const { product: hidden, variant } = await makeProduct(5, { forSale: false })
  expect(await findProduct(payload, hidden.slug)).toBeNull()
  expect((await listProducts(payload)).some((p) => p.product.id === hidden.id)).toBe(false)
  for (const path of [`products/${hidden.id}`, `variants/${variant.id}`]) {
    expect((await api('GET', path)).status).toBe(404)
    expect((await api('GET', path, undefined, admin)).status).toBe(200)
  }
  expect((await api('GET', `variants?where[product][equals]=${hidden.id}`)).body).toMatchObject({ docs: [] })
})
test('the public sees what is left, but not the total stock', async () => {
  const { product, variant } = await makeProduct(7)
  await buy(variant.id, 2)
  const seen = await api('GET', `variants/${variant.id}`)
  expect(seen.body).toMatchObject({ left: 5 })
  expect(seen.body).not.toHaveProperty('totalStock')
  expect((await api('GET', `variants/${variant.id}?select[left]=true`)).body).toMatchObject({ left: 5 })
  expect((await api('GET', `variants/${variant.id}?select[totalStock]=true`)).body).not.toHaveProperty('totalStock')
  for (const path of [`products/${product.id}`, `products/${product.id}?depth=3`, 'variants?limit=0']) {
    expect(JSON.stringify((await api('GET', path)).body)).not.toContain('totalStock')
  }
  expect((await api('GET', `products/${product.id}`)).body).toMatchObject({ variants: { docs: [{ id: variant.id, left: 5 }] } })
  const shop = await findProduct(payload, product.slug)
  expect(shop?.variants).toMatchObject([{ id: variant.id, left: 5 }])
  expect(JSON.stringify([shop, await listProducts(payload)])).not.toContain('totalStock')
})
test('orders are private, and nobody creates or deletes them through the API', async () => {
  const { variant } = await makeProduct(1)
  await buy(variant.id)
  const [order] = await ordersOf(variant.id)
  expect(order).toBeDefined()
  for (const path of ['orders', `orders/${order?.id}`, 'orders/count']) expect((await api('GET', path)).status).toBe(403)
  for (const who of ['', admin]) {
    expect((await api('POST', 'orders', { lines: [{ variant: variant.id, quantity: 1 }] }, who)).status).toBe(403)
    expect((await api('DELETE', `orders/${order?.id}`, undefined, who)).status).toBe(403)
  }
})
test('a login that is not an admin gets nothing extra', async () => {
  // Stands for a future customer login: signed in, but from another collection.
  const user = { id: randomUUID(), collection: 'shoppers' } as never
  await expect(payload.find({ collection: 'orders', overrideAccess: false, user })).rejects.toThrow()
  await expect(payload.find({ collection: 'admins', overrideAccess: false, user })).rejects.toThrow()
  await expect(payload.create({ collection: 'products', data: { title: 'x', slug: randomUUID(), newVariantPrice: 100 }, overrideAccess: false, user })).rejects.toThrow()
  const { variant } = await makeProduct(3)
  await expect(payload.update({ collection: 'variants', id: variant.id, data: { totalStock: 9 }, overrideAccess: false, user })).rejects.toThrow()
  await expect(payload.delete({ collection: 'variants', id: variant.id, overrideAccess: false, user })).rejects.toThrow()
  const seen = await payload.findByID({ collection: 'variants', id: variant.id, overrideAccess: false, user })
  expect(seen).not.toHaveProperty('totalStock')
})
test('an admin can tick shipped but not change the sale', async () => {
  const { variant } = await makeProduct(1)
  await buy(variant.id)
  const [order] = await ordersOf(variant.id)
  const [line] = order?.lines ?? []
  const change = { shipped: true, status: 'paid', total: 1, returnCode: 'x', orderNumber: 'MC-00000000', lines: [{ ...line, sku: 'X', title: 'x', unitPrice: 1, quantity: 9 }] }
  const saved = await api('PATCH', `orders/${order?.id}`, change, admin)
  expect(saved.status).toBe(200)
  expect(JSON.stringify(saved.body)).not.toContain('returnCode')
  expect((await ordersOf(variant.id))[0]).toMatchObject({ shipped: true, status: 'pending', total: 2500, orderNumber: order?.orderNumber, lines: order?.lines })
})
test('a product with orders cannot be deleted, even while someone is buying it', async () => {
  const { product, variant } = await makeProduct(1)
  await buy(variant.id)
  expect((await api('DELETE', `products/${product.id}`, undefined, admin)).status).toBe(409)
  expect((await api('DELETE', `products?where[id][equals]=${product.id}`, undefined, admin)).status).toBe(400)
  expect(await variantsOf(product.id)).toHaveLength(1)
  const seen = new Set<number>()
  for (let round = 0; round < 25; round++) {
    const target = await makeProduct(1)
    const [bought, deleted] = await Promise.all([pause(Math.random() * 12).then(() => buy(target.variant.id)), pause(Math.random() * 6).then(() => api('DELETE', `products/${target.product.id}`, undefined, admin))])
    expect([bought.status, deleted.status]).toEqual(deleted.status === 200 ? [409, 200] : [200, 409])
    seen.add(deleted.status)
  }
  expect(seen.size).toBe(2)
})
test('a variant with orders cannot be deleted, even while someone is buying it', async () => {
  const seen = new Set<number>()
  for (let round = 0; round < 25; round++) {
    const { product } = await makeProduct(0, { options: [{ name: 'Size', values: ['A4', 'A3'] }] })
    const target = await editVariant((await variantNamed(product.id, 'A3')).id, { totalStock: 1 })
    const [bought, deleted] = await Promise.all([pause(Math.random() * 12).then(() => buy(target.id)), pause(Math.random() * 6).then(() => api('DELETE', `variants/${target.id}`, undefined, admin))])
    expect([bought.status, deleted.status]).toEqual(deleted.status === 200 ? [409, 200] : [200, 409])
    seen.add(deleted.status)
  }
  expect(seen.size).toBe(2)
})
test('prices and stock must be whole numbers', async () => {
  const { variant } = await makeProduct(1)
  for (const bad of [{ price: 25.5 }, { price: 10 }, { totalStock: 1.5 }, { totalStock: -1 }]) await expect(editVariant(variant.id, bad)).rejects.toThrow()
  expect(await payload.findByID({ collection: 'variants', id: variant.id })).toMatchObject({ price: 2500, totalStock: 1 })
  for (const newVariantPrice of [25.5, 10]) await expect(payload.create({ collection: 'products', data: { title: 'x', slug: randomUUID(), newVariantPrice } })).rejects.toThrow()
})
