import { expect, test } from 'vitest'
import { resetDemo } from '@/store/demo'
import type { Product } from '@/payload-types'
import { findProduct } from '@/store/products'
import { buy, editVariant, makeProduct, ordersOf, payload, variantNamed, variantsOf } from './helpers'

test('the reset does nothing when the demo setting is off', async () => {
  const { variant } = await makeProduct(1)
  await buy(variant.id)
  expect(await resetDemo(payload, false)).toBe(false)
  expect(await ordersOf(variant.id)).toHaveLength(1)
})
/** A sample product, as the admin sees it. */
async function sample(slug: string): Promise<Product> {
  const [product] = (await payload.find({ collection: 'products', where: { slug: { equals: slug } }, depth: 0 })).docs
  if (!product) throw new Error(`Seed product ${slug} missing`)
  return product
}
/** Everything about the variants that a reset must put back. */
const stateOf = async (product: string): Promise<object[]> =>
  (await variantsOf(product)).map(({ id, name, sku, price, totalStock, active }) => ({ id, name, sku, price, totalStock, active }))

test('the reset puts sample products and stock back and deletes orders, every time it runs', async () => {
  expect(await resetDemo(payload, true)).toBe(true)
  const first = await sample('blue-print')
  const before = await stateOf(first.id)
  const a4 = await variantNamed(first.id, 'A4')
  const a3 = await variantNamed(first.id, 'A3')
  expect((await buy(a4.id, 3)).status).toBe(200)
  await editVariant(a4.id, { price: 100, totalStock: 77 })
  await editVariant(a3.id, { active: false })
  await payload.update({ collection: 'products', id: first.id, data: { title: 'Changed', newVariantPrice: 100, forSale: false, options: [{ name: 'Size', values: ['A4', 'A3'] }] } })
  await resetDemo(payload, true)
  await resetDemo(payload, true)
  expect(await sample('blue-print')).toMatchObject({ id: first.id, title: first.title, newVariantPrice: first.newVariantPrice, forSale: true })
  expect(await stateOf(first.id)).toEqual(before)
  const shop = await findProduct(payload, 'blue-print')
  expect(shop?.variants.map((v) => v.name)).toEqual(['A4', 'A3', 'A2'])
  for (const { id, price, left } of shop?.variants ?? []) expect(before).toContainEqual(expect.objectContaining({ id, price, totalStock: left }))
  expect((await payload.count({ collection: 'orders' })).totalDocs).toBe(0)
})
test('the samples show variants, and seeding again changes nothing', async () => {
  await resetDemo(payload, true)
  const slugs = ['blue-print', 'green-hills', 'red-sun']
  const everything = async (): Promise<unknown[]> => [
    await Promise.all(slugs.map(async (slug) => { const { id, title } = await sample(slug); return { id, title, variants: await stateOf(id) } })),
    (await payload.count({ collection: 'products' })).totalDocs, (await payload.count({ collection: 'variants' })).totalDocs, (await payload.count({ collection: 'media' })).totalDocs,
  ]
  const before = await everything()
  await resetDemo(payload, true)
  expect(await everything()).toEqual(before)

  const [blue, hills, sun] = await Promise.all(slugs.map(async (slug) => (await findProduct(payload, slug))?.variants ?? []))
  expect(blue?.map((v) => v.name)).toEqual(['A4', 'A3', 'A2'])
  expect(new Set(blue?.map((v) => v.price)).size).toBe(3)
  expect(blue?.[0]?.left).toBeGreaterThanOrEqual(3)
  expect(blue?.[1]?.left).toBeGreaterThanOrEqual(3)
  expect(blue?.[2]?.left).toBe(0)
  expect(hills?.map((v) => v.name)).toEqual(['A4 / None', 'A4 / Oak', 'A3 / None', 'A3 / Oak'])
  expect(sun?.map((v) => [v.name, v.left])).toEqual([['Default', 1]])
})
