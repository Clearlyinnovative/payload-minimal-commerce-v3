// Two products can never share an address in the shop.
import { expect, test } from 'vitest'
import { makeProduct, payload, shortSlug, together } from './helpers'

const withSlug = async (slug: string): Promise<number> => (await payload.count({ collection: 'products', where: { slug: { equals: slug } } })).totalDocs

test('a second product with the same slug is refused, and so is changing one to it', async () => {
  const slug = shortSlug()
  await makeProduct(1, { slug })
  await expect(makeProduct(1, { slug })).rejects.toMatchObject({ status: 400 })
  const { product } = await makeProduct(1)
  await expect(payload.update({ collection: 'products', id: product.id, data: { slug } })).rejects.toMatchObject({ status: 400 })
  expect(await withSlug(slug)).toBe(1)
})

test('of ten products saved at once with the same slug, one is made', async () => {
  const slug = shortSlug()
  const made = await together(10, () => makeProduct(1, { slug }).then(() => true, () => false))
  expect(made.filter(Boolean)).toHaveLength(1)
  expect(await withSlug(slug)).toBe(1)
})
