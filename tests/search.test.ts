import { beforeAll, expect, test } from 'vitest'
import sitemap from '@/app/sitemap'
import { findProduct, listProducts } from '@/store/products'
import { productMarkup } from '@/store/search'
import { buy, editVariant, makePhoto, makeProduct, payload, shortSlug, variantNamed } from './helpers'

let photo = ''
beforeAll(async () => { photo = await makePhoto() })
/** The product data a shopper's page would carry, or null. */
async function markupOf(slug: string): Promise<{ text: string; data: Record<string, unknown> } | null> {
  const shop = await findProduct(payload, slug)
  const text = shop && productMarkup(shop)
  return text ? { text, data: JSON.parse(text) as Record<string, unknown> } : null
}

test('product data has what Google requires', async () => {
  const { product: { slug }, sku } = await makeProduct(3, { title: 'Blue print', description: 'A2', price: 1805, photos: [photo] })
  expect((await markupOf(slug))?.data).toMatchObject({
    '@context': 'https://schema.org', '@type': 'Product', name: 'Blue print', description: 'A2', sku,
    image: [expect.stringMatching(/^http:\/\/localhost:3000\/api\/media\/file\/square.*\.png$/)],
    offers: { '@type': 'Offer', url: `http://localhost:3000/products/${slug}`, price: '18.05', priceCurrency: 'USD', availability: 'https://schema.org/InStock' },
  })
})
test('product data follows the stock', async () => {
  const { product: { slug }, variant } = await makeProduct(1, { photos: [photo] })
  await buy(variant.id)
  expect((await markupOf(slug))?.data).toMatchObject({ offers: { availability: 'https://schema.org/OutOfStock' } })
})
test('a title cannot break out of the script tag', async () => {
  const title = '</script><script>alert(1)</script><!-- "quoted" & more'
  const { product: { slug } } = await makeProduct(1, { title, photos: [photo] })
  const markup = await markupOf(slug)
  expect(markup?.text).not.toContain('<')
  expect(markup?.data).toMatchObject({ name: title })
})
test('a product without a photo has no product data, because Google requires one', async () => {
  expect(await markupOf((await makeProduct(1)).product.slug)).toBeNull()
  expect(await markupOf((await makeProduct(1, { options: [{ name: 'Size', values: ['A4', 'A3'] }] })).product.slug)).toBeNull()
})
test('the list and the sitemap have every product for sale, not only the first ten', async () => {
  const made = await Promise.all(Array.from({ length: 12 }, () => makeProduct(1)))
  const listed = (await listProducts(payload)).map((p) => p.product.slug)
  const mapped = (await sitemap()).map((entry) => entry.url)
  for (const { product: { slug } } of made) {
    expect(listed).toContain(slug)
    expect(mapped).toContain(`http://localhost:3000/products/${slug}`)
  }
})
test('the sitemap lists products for sale, never hidden ones, and follows changes', async () => {
  const addresses = async (): Promise<string[]> => (await sitemap()).map((entry) => entry.url)
  const { product: { id, slug } } = await makeProduct(1, { forSale: false })
  const page = `http://localhost:3000/products/${slug}`
  expect(await addresses()).toContain('http://localhost:3000')
  expect(await addresses()).not.toContain(page)
  await payload.update({ collection: 'products', id, data: { forSale: true } })
  expect(await addresses()).toContain(page)
  await payload.update({ collection: 'products', id, data: { forSale: false } })
  expect(await addresses()).not.toContain(page)
})
test('a product with options is described to Google as a group, with a SKU and an address for each variant', async () => {
  const own = await makePhoto('own.png')
  const options = [{ name: 'Size', values: ['A4', 'A3'] }, { name: 'Color', values: ['Black'] }, { name: 'Frame', values: ['</script>'] }]
  const { product } = await makeProduct(3, { slug: shortSlug(), title: 'Hills', description: 'Green', price: 1805, photos: [photo], options })
  const [a4, a3] = [await variantNamed(product.id, 'A4 / Black / </script>'), await variantNamed(product.id, 'A3 / Black / </script>')]
  await editVariant(a4.id, { price: 1805, totalStock: 3 })
  await editVariant(a3.id, { price: 2400, totalStock: 0, photo: own })
  const markup = await markupOf(product.slug)
  const page = `http://localhost:3000/products/${product.slug}`
  expect(markup?.text).not.toContain('<')
  expect(markup?.data).toMatchObject({ '@context': 'https://schema.org', '@type': 'ProductGroup', productGroupID: product.id, name: 'Hills', description: 'Green', url: page })
  // Only the options schema.org knows. Frame is not one of them.
  expect((markup?.data['variesBy'] as string[]).map((by) => by.replace('https://schema.org/', '')).sort()).toEqual(['color', 'size'])
  const described = (sku: string, size: string, price: string, availability: string, file: string): object => ({
    '@type': 'Product', sku, size, color: 'Black', name: expect.stringContaining(size),
    offers: { '@type': 'Offer', url: `${page}?variant=${sku}`, price, priceCurrency: 'USD', availability: `https://schema.org/${availability}` },
    image: expect.toSatisfy((image: unknown) => new RegExp(`http://localhost:3000/api/media/file/${file}`).test(JSON.stringify(image))),
  })
  expect(markup?.data['hasVariant']).toHaveLength(2)
  expect(markup?.data['hasVariant']).toMatchObject([described(a4.sku, 'A4', '18.05', 'InStock', 'square'), described(a3.sku, 'A3', '24.00', 'OutOfStock', 'own')])
})
test('a variant that is switched off is left out of the product data', async () => {
  const { product } = await makeProduct(1, { photos: [photo], options: [{ name: 'Size', values: ['A4', 'A3'] }] })
  const off = await editVariant((await variantNamed(product.id, 'A3')).id, { active: false })
  const markup = await markupOf(product.slug)
  expect(markup?.data['hasVariant']).toHaveLength(1)
  expect(markup?.text).not.toContain(off.sku)
})
test('a product whose variants are all switched off leaves the shop, and comes back with one', async () => {
  const { product, variant } = await makeProduct(1, { photos: [photo] })
  const page = `http://localhost:3000/products/${product.slug}`
  const shown = async (): Promise<boolean[]> => [
    (await findProduct(payload, product.slug)) !== null,
    (await listProducts(payload)).some((p) => p.product.id === product.id),
    (await sitemap()).some((entry) => entry.url === page),
  ]
  expect(await shown()).toEqual([true, true, true])
  await editVariant(variant.id, { active: false })
  expect(await shown()).toEqual([false, false, false])
  await editVariant(variant.id, { active: true })
  expect(await shown()).toEqual([true, true, true])
})
