// The sample products and the demo's reset. Both can run again and again: what already matches is not saved.
import type { BasePayload } from 'payload'
import sharp from 'sharp'
import { env } from '../env'
import type { Product, Variant } from '../payload-types'
import { combinations, DEFAULT_NAME, suggestSku } from './variants'

type Sample = {
  slug: string
  title: string
  description: string
  options: NonNullable<Product['options']>
  /** Price and total stock of each variant, by its name. */
  variants: Record<string, [price: number, totalStock: number]>
  alt: string
  art: string
}

// Three made-up art prints. The pictures are drawn here, so the store ships no image files.
const samples: Sample[] = [
  {
    slug: 'blue-print',
    title: 'Blue Print',
    description: 'A calm study of circles and lines on deep blue. Printed on heavy matte paper.',
    options: [{ name: 'Size', values: ['A4', 'A3', 'A2'] }],
    variants: { A4: [1800, 25], A3: [2600, 10], A2: [3800, 0] },
    alt: 'White circles and fine lines on a deep blue field',
    art: '<rect width="800" height="1000" fill="#1e3a8a"/><g fill="none" stroke="#f8fafc" stroke-width="6"><circle cx="400" cy="420" r="230"/><circle cx="400" cy="420" r="140"/><path d="M100 760H700M160 820H640M400 80V760"/></g>',
  },
  {
    slug: 'green-hills',
    title: 'Green Hills',
    description: 'Soft rolling hills under a pale morning sun. Printed on heavy matte paper, with or without an oak frame.',
    options: [
      { name: 'Size', values: ['A4', 'A3'] },
      { name: 'Frame', values: ['None', 'Oak'] },
    ],
    variants: { 'A4 / None': [2400, 6], 'A4 / Oak': [3900, 4], 'A3 / None': [3400, 5], 'A3 / Oak': [4900, 3] },
    alt: 'Layered green hills under a pale yellow sun',
    art: '<rect width="800" height="1000" fill="#ecfccb"/><circle cx="560" cy="270" r="120" fill="#facc15"/><path d="M0 620Q220 420 470 620T800 560V1000H0Z" fill="#65a30d"/><path d="M0 760Q300 590 560 760T800 740V1000H0Z" fill="#3f6212"/>',
  },
  {
    slug: 'red-sun',
    title: 'Red Sun, Artist Proof',
    description: 'The one proof copy of a red sun setting over still water. Once it is gone, it is gone.',
    options: [],
    variants: { [DEFAULT_NAME]: [6500, 1] },
    alt: 'A large red sun above dark horizontal bands of water',
    art: '<rect width="800" height="1000" fill="#fef3c7"/><circle cx="400" cy="440" r="240" fill="#dc2626"/><path d="M0 620H800V1000H0Z" fill="#292524"/><g stroke="#fef3c7" stroke-width="10"><path d="M230 670H570M290 730H510M340 790H460"/></g>',
  },
]

/** The id of the sample's photo, found by its description, so a second run uploads nothing. */
async function photoFor(payload: BasePayload, { slug, alt, art }: Sample): Promise<string> {
  const [found] = (await payload.find({ collection: 'media', where: { alt: { equals: alt } }, limit: 1, depth: 0 })).docs
  if (found) return found.id
  const data = await sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="800" height="1000">${art}</svg>`)).png().toBuffer()
  const file = { data, mimetype: 'image/png', name: `${slug}.png`, size: data.length }
  return (await payload.create({ collection: 'media', data: { alt }, file })).id
}

// The fields a sample sets, as one text that can be compared.
const summary = (product: Partial<Product>): string =>
  JSON.stringify([product.title, product.description, product.forSale, product.newVariantPrice, (product.options ?? []).map(({ name, values }) => [name, values]), product.photos ?? []])

const variantsOf = async (payload: BasePayload, productId: string): Promise<Variant[]> =>
  (await payload.find({ collection: 'variants', where: { product: { equals: productId } }, depth: 0, pagination: false })).docs

/** Creates one sample, or puts it and its variants back as they were. Saves only what differs. */
async function seedProduct(payload: BasePayload, sample: Sample): Promise<void> {
  const { slug, title, description, options } = sample
  const newVariantPrice = Math.min(...Object.values(sample.variants).map(([price]) => price))
  const data = { slug, title, description, options, newVariantPrice, forSale: true, photos: [await photoFor(payload, sample)] }
  const [found] = (await payload.find({ collection: 'products', where: { slug: { equals: slug } }, limit: 1, depth: 0, joins: false })).docs
  // Saving an unchanged product would still move its "updated at" time.
  let product = found ?? (await payload.create({ collection: 'products', depth: 0, data }))
  if (summary(product) !== summary(data)) product = await payload.update({ collection: 'products', id: product.id, depth: 0, data })
  let variants = await variantsOf(payload, product.id)
  // A deleted variant is made again by saving its product.
  if (Object.keys(sample.variants).some((name) => !variants.some((variant) => variant.name === name))) {
    await payload.update({ collection: 'products', id: product.id, depth: 0, data })
    variants = await variantsOf(payload, product.id)
  }
  for (const choices of combinations(options)) {
    const name = choices.map(({ value }) => value).join(' / ') || DEFAULT_NAME
    const variant = variants.find((each) => each.name === name)
    const values = sample.variants[name]
    if (!variant || !values) throw new Error(`The sample ${slug} has no variant ${name}`)
    const [price, totalStock] = values
    const wanted = { price, totalStock, active: true, sku: await suggestSku(payload, {}, slug, choices, variant.id), photo: null }
    const current: Record<string, unknown> = { ...variant, photo: variant.photo ?? null }
    if (Object.entries(wanted).some(([field, value]) => current[field] !== value)) await payload.update({ collection: 'variants', id: variant.id, depth: 0, data: wanted })
  }
}

/** Creates the sample products, or puts them back as they were, found by slug. Running it twice changes nothing. Throws if the database fails. */
export async function seedProducts(payload: BasePayload): Promise<void> {
  for (const sample of samples) await seedProduct(payload, sample)
}

/**
 * Resets the public demo: deletes every order, which also returns the stock, then restores the samples. Whatever else was added stays.
 * Returns false and changes nothing when demo mode is off. Throws if an order cannot be deleted or the database fails.
 */
export async function resetDemo(payload: BasePayload, demoMode: boolean = env.DEMO_MODE): Promise<boolean> {
  if (!demoMode) return false
  // A delete with `where` reports failures in `errors` instead of throwing.
  const { errors } = await payload.delete({ collection: 'orders', depth: 0, where: { id: { exists: true } } })
  if (errors.length) throw new Error(`The demo reset could not delete these orders: ${errors.map(({ id }) => id).join(', ')}`)
  await seedProducts(payload)
  return true
}
