import { randomUUID } from 'node:crypto'
import { beforeAll, expect, test } from 'vitest'
import type { Product } from '@/payload-types'
import { findProduct, listProducts } from '@/store/products'
import { adminHeader, api, buy, deliver, editVariant, EXPIRED, makePhoto, makeProduct, payload, shortSlug, variantNamed, variantsOf } from './helpers'

let admin = ''
beforeAll(async () => { admin = await adminHeader() })

type Options = NonNullable<Product['options']>
const size = (...values: string[]): Options[number] => ({ name: 'Size', values })
const frame = (...values: string[]): Options[number] => ({ name: 'Frame', values })
const create = (options: Options = [], slug = shortSlug()): Promise<Product> =>
  payload.create({ collection: 'products', depth: 0, data: { title: 'Print', slug, newVariantPrice: 1900, forSale: true, options } })
const setOptions = (id: string, options: Options): Promise<Product> => payload.update({ collection: 'products', id, depth: 0, data: { options } })
/** Each variant's name and whether it is switched on, in name order. */
const switches = async (product: string): Promise<[string, boolean | null | undefined][]> =>
  (await variantsOf(product)).map((v): [string, boolean | null | undefined] => [v.name, v.active]).sort(([a], [b]) => a.localeCompare(b))
const idsOf = async (product: string): Promise<string[]> => (await variantsOf(product)).map((v) => v.id)

test('saving a product makes a variant for every combination of its options', async () => {
  const slug = shortSlug()
  const { id } = await create([size('A4', 'A3'), frame('None', 'Oak')], slug)
  const made = await variantsOf(id)
  expect(made.map((v) => v.name).sort()).toEqual(['A3 / None', 'A3 / Oak', 'A4 / None', 'A4 / Oak'])
  for (const variant of made) {
    expect(variant).toMatchObject({ product: id, price: 1900, totalStock: 0, left: 0, active: true, sku: `${slug}-${variant.name.replace(' / ', '-')}`.toUpperCase() })
  }
  expect((await variantNamed(id, 'A3 / Oak')).options).toMatchObject([{ name: 'Size', value: 'A3' }, { name: 'Frame', value: 'Oak' }])
  await payload.update({ collection: 'products', id, data: { title: 'Again' } })
  expect(await idsOf(id)).toEqual(made.map((v) => v.id))
})
test('a new combination gets the price for new variants, and the others keep theirs', async () => {
  const { id } = await create([size('A4')])
  await payload.update({ collection: 'products', id, data: { newVariantPrice: 2700 } })
  expect((await variantNamed(id, 'A4')).price).toBe(1900)
  await setOptions(id, [size('A4', 'A3')])
  expect((await variantNamed(id, 'A4')).price).toBe(1900)
  expect((await variantNamed(id, 'A3')).price).toBe(2700)
})
test('a product without options gets one Default variant', async () => {
  const slug = shortSlug()
  const { id } = await create([], slug)
  await payload.update({ collection: 'products', id, data: { title: 'Again' } })
  expect(await variantsOf(id)).toMatchObject([{ name: 'Default', sku: slug.toUpperCase(), price: 1900, totalStock: 0, active: true }])
})
test('a suggested SKU that is taken gets a number', async () => {
  const slug = shortSlug()
  const { variant: first } = await makeProduct(1)
  const { variant: second } = await makeProduct(1)
  await editVariant(first.id, { sku: slug.toUpperCase() })
  const taken = await create([], slug)
  expect((await variantNamed(taken.id, 'Default')).sku).toBe(`${slug}-2`.toUpperCase())
  const next = shortSlug()
  await editVariant(first.id, { sku: next.toUpperCase() })
  await editVariant(second.id, { sku: `${next}-2`.toUpperCase() })
  expect((await variantNamed((await create([], next)).id, 'Default')).sku).toBe(`${next}-3`.toUpperCase())
})
test('options that cannot make sense are refused', async () => {
  const bad: Options[] = [
    [size('A4'), frame('Oak'), { name: 'Colour', values: ['Red'] }, { name: 'Paper', values: ['Matte'] }],
    [size('A4'), { name: ' size ', values: ['A3'] }],
    [size('A4', ' a4 ')],
    [size()],
  ]
  for (const options of bad) {
    const slug = shortSlug()
    await expect(create(options, slug)).rejects.toThrow()
    expect((await payload.count({ collection: 'products', where: { slug: { equals: slug } } })).totalDocs).toBe(0)
  }
})
test('a hundred combinations are allowed, and more are refused with a clear message', async () => {
  const values = (count: number, letter: string): string[] => Array.from({ length: count }, (_, i) => `${letter}${i}`)
  const { id } = await create([size(...values(10, 'S')), frame(...values(10, 'F'))])
  expect(await variantsOf(id)).toHaveLength(100)
  const slug = shortSlug()
  await expect(create([size(...values(101, 'S'))], slug)).rejects.toThrow(/100/)
  expect((await payload.count({ collection: 'products', where: { slug: { equals: slug } } })).totalDocs).toBe(0)
  await expect(setOptions(id, [size(...values(11, 'S')), frame(...values(10, 'F'))])).rejects.toThrow(/100/)
  expect(await variantsOf(id)).toHaveLength(100)
})
test('a combination that is removed is switched off, not deleted, and comes back', async () => {
  const { id } = await create([size('A4', 'A3')])
  const a3 = await editVariant((await variantNamed(id, 'A3')).id, { price: 4200, totalStock: 6 })
  const ids = await idsOf(id)
  await setOptions(id, [size('A4')])
  expect(await switches(id)).toEqual([['A3', false], ['A4', true]])
  expect(await idsOf(id)).toEqual(ids)
  await setOptions(id, [size('A4', 'A3')])
  expect(await switches(id)).toEqual([['A3', true], ['A4', true]])
  expect(await idsOf(id)).toEqual(ids)
  expect(await variantNamed(id, 'A3')).toMatchObject({ id: a3.id, sku: a3.sku, price: 4200, totalStock: 6 })
})
test('the Default variant is switched off by adding options, and comes back without them', async () => {
  const { id } = await create()
  const [first] = await variantsOf(id)
  await setOptions(id, [size('A4')])
  expect(await switches(id)).toEqual([['A4', true], ['Default', false]])
  await setOptions(id, [])
  expect(await switches(id)).toEqual([['A4', false], ['Default', true]])
  expect((await variantNamed(id, 'Default')).id).toBe(first?.id)
})
test('a variant the owner switched off stays off when the product is saved again', async () => {
  const { id } = await create([size('A4', 'A3')])
  await editVariant((await variantNamed(id, 'A3')).id, { active: false })
  await payload.update({ collection: 'products', id, data: { title: 'Again' } })
  expect(await switches(id)).toEqual([['A3', false], ['A4', true]])
  // The admin sends every field back, the unchanged options too.
  const { body } = await api('GET', `products/${id}?depth=0`, undefined, admin)
  const saved = await api('PATCH', `products/${id}`, { title: 'Once more', options: body['options'] }, admin)
  expect(saved.status).toBe(200)
  expect(await switches(id)).toEqual([['A3', false], ['A4', true]])
})
test('a SKU is required, unique, and stored trimmed and in capitals', async () => {
  const { variant } = await makeProduct(1)
  const other = await makeProduct(1)
  const code = `ab.c_d-${randomUUID().slice(0, 8)}`
  expect((await editVariant(variant.id, { sku: `  ${code}  ` })).sku).toBe(code.toUpperCase())
  for (const sku of [code, ` ${code.toUpperCase()} `, '', '   ', null, 'TWO WORDS', 'A/B', 'A?B', 'CAFÉ', 'X'.repeat(65)]) {
    await expect(editVariant(other.variant.id, { sku: sku as string })).rejects.toThrow()
  }
  expect((await variantsOf(other.product.id))[0]?.sku).toBe(other.sku)
  const longest = `${randomUUID()}${'X'.repeat(28)}`.toUpperCase()
  expect((await editVariant(other.variant.id, { sku: longest })).sku).toBe(longest)
})
test('nobody creates a variant by hand, moves it, or changes it without being an admin', async () => {
  const { product, variant } = await makeProduct(1)
  const other = await makeProduct(1)
  const data = { product: product.id, name: 'Extra', sku: `EXTRA-${randomUUID()}`.slice(0, 64), optionKey: 'extra', price: 2500, totalStock: 1 }
  for (const who of ['', admin]) expect((await api('POST', 'variants', data, who)).status).toBe(403)
  expect((await api('PATCH', `variants/${variant.id}`, { price: 100 })).status).toBe(403)
  expect((await api('DELETE', `variants/${variant.id}`)).status).toBe(403)
  await api('PATCH', `variants/${variant.id}`, { product: other.product.id }, admin)
  expect(await variantsOf(product.id)).toMatchObject([{ id: variant.id, price: 2500 }])
  expect(await variantsOf(other.product.id)).toHaveLength(1)
})
test('a variant with orders cannot be deleted, even after the order expired', async () => {
  const { product } = await makeProduct(0, { options: [size('A4', 'A3')] })
  const sold = await editVariant((await variantNamed(product.id, 'A3')).id, { totalStock: 1 })
  const { reference } = await buy(sold.id)
  await deliver(EXPIRED, reference)
  const refused = await api('DELETE', `variants/${sold.id}`, undefined, admin)
  expect(refused.status).toBe(409)
  expect(JSON.stringify(refused.body)).toMatch(/switch it off/i)
  expect(await variantsOf(product.id)).toHaveLength(2)
})
test('a product keeps its last variant, but an unsold product can be deleted with all of them', async () => {
  const { product } = await makeProduct(1, { options: [size('A4', 'A3')] })
  const [a4, a3] = [await variantNamed(product.id, 'A4'), await variantNamed(product.id, 'A3')]
  expect((await api('DELETE', `variants/${a3.id}`, undefined, admin)).status).toBe(200)
  expect((await api('DELETE', `variants/${a4.id}`, undefined, admin)).status).toBe(409)
  expect(await idsOf(product.id)).toEqual([a4.id])
  const whole = await makeProduct(1, { options: [size('A4', 'A3')] })
  expect((await api('DELETE', `products/${whole.product.id}`, undefined, admin)).status).toBe(200)
  expect(await variantsOf(whole.product.id)).toHaveLength(0)
  expect((await payload.count({ collection: 'variants', where: { sku: { equals: whole.sku } } })).totalDocs).toBe(0)
})
test('the public reads only variants that are switched on, directly or through the product', async () => {
  const { product, variant } = await makeProduct(1, { options: [size('A4', 'A3')] })
  const off = await editVariant((await variantNamed(product.id, 'A3')).id, { active: false, totalStock: 4 })
  expect((await api('GET', `variants/${variant.id}`)).status).toBe(200)
  expect((await api('GET', `variants/${off.id}`)).status).toBe(404)
  expect((await api('GET', `variants/${off.id}`, undefined, admin)).body).toMatchObject({ totalStock: 4 })
  for (const path of [`variants?where[product][equals]=${product.id}`, `products/${product.id}?depth=3`]) {
    const seen = JSON.stringify((await api('GET', path)).body)
    expect(seen).toContain(variant.id)
    for (const secret of [off.id, off.sku, 'totalStock']) expect(seen).not.toContain(secret)
  }
  expect((await findProduct(payload, product.slug))?.variants.map((v) => v.id)).toEqual([variant.id])
  expect((await listProducts(payload)).find((p) => p.product.id === product.id)?.variants.map((v) => v.id)).toEqual([variant.id])
})
test('shoppers get variants in the order of the options, with their photos loaded', async () => {
  const photo = await makePhoto()
  const slug = shortSlug()
  const { product } = await makeProduct(1, { slug, photos: [photo], options: [size('A4', 'A3', 'A2')] })
  await setOptions(product.id, [size('A5', 'A4', 'A3', 'A2')])
  await editVariant((await variantNamed(product.id, 'A3')).id, { photo })
  const shop = await findProduct(payload, slug)
  const listed = (await listProducts(payload)).find((p) => p.product.id === product.id)
  for (const seen of [shop, listed]) {
    expect(seen?.variants.map((v) => v.name)).toEqual(['A5', 'A4', 'A3', 'A2'])
    expect(seen?.variants[2]?.photo).toMatchObject({ id: photo, url: expect.any(String) })
    expect(seen?.product.photos).toMatchObject([{ id: photo, url: expect.any(String) }])
  }
})
