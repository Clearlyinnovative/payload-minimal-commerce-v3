// Products, and what a shopper may see of them. Pages and the sitemap read through listProducts and findProduct.
import { sql } from '@payloadcms/db-postgres'
import { APIError, ValidationError, type BasePayload, type CollectionAfterChangeHook, type CollectionBeforeOperationHook, type CollectionBeforeValidateHook, type CollectionConfig, type Where } from 'payload'
import { price, variantGrid } from '../admin/config'
import { currencyDecimals, moneyText, priceText } from '../admin/price-input'
import { isAdmin } from '../collections/admins'
import { env } from '../env'
import type { Media, Product, Variant } from '../payload-types'
import { dbFor, oneEditAtATime, takeTurn } from './db'
import { wholeNumber } from './schemas'
import { combinations, LOWEST_PRICE, MAX_OPTIONS, optionKey, optionsProblem, syncVariants } from './variants'

const slugShape = /^[a-z0-9]+(-[a-z0-9]+)*$/
const trim = (value: unknown): unknown => (typeof value === 'string' ? value.trim() : value)
const trimmed = ({ value }: { value?: unknown }): unknown => (Array.isArray(value) ? value.map(trim) : trim(value))

// Not a field's `validate`: the message of the error it raises names only the field, so a script would not learn why.
const checkOptions: CollectionBeforeValidateHook<Product> = ({ data, req }) => {
  const problem = optionsProblem(data?.options)
  // The label is what the error's message shows.
  if (problem) throw new ValidationError({ collection: 'products', errors: [{ path: 'options', label: `Options. ${problem}`, message: problem }] }, req.t)
  return data
}

// Runs inside the save's transaction, so a product is never saved without its variants.
const makeVariants: CollectionAfterChangeHook<Product> = async ({ doc, previousDoc, operation, req }) => {
  await syncVariants(req, doc.id, operation === 'update' ? (previousDoc.options ?? []) : undefined)
  return doc
}

// Creating a product also locks the photos it shows, so it takes the turn that deleting a photo takes.
// Otherwise each could wait for the other, and Postgres would end one of the two.
const createInTurn: CollectionBeforeOperationHook = async ({ args, operation, req }) => {
  if (operation === 'create') await takeTurn(req.payload, req, 'products')
  return args
}

/**
 * What the store sells. Its variants hold the price and stock. The public reads products that are for sale, without
 * `newVariantPrice`. Saving makes the variants; a product with orders cannot be deleted, and deleting one deletes its variants.
 */
export const products: CollectionConfig = {
  slug: 'products',
  admin: { useAsTitle: 'title', defaultColumns: ['title', 'slug', 'forSale', 'updatedAt'] },
  access: {
    read: ({ req }) => isAdmin({ req }) || { forSale: { equals: true } },
    create: isAdmin,
    update: isAdmin,
    delete: isAdmin,
  },
  hooks: {
    beforeOperation: [oneEditAtATime, createInTurn],
    beforeValidate: [checkOptions],
    afterChange: [makeVariants],
    beforeDelete: [
      async ({ req, id }) => {
        // The turns are taken in the same order everywhere: products, then the product's row, then variants.
        await takeTurn(req.payload, req, 'products')
        const db = await dbFor(req.payload, req)
        // The lock stops someone from buying the product between the check and the delete.
        await db.execute(sql`SELECT id FROM products WHERE id = ${id} FOR UPDATE`)
        const where: Where = { product: { equals: id } }
        const { docs } = await req.payload.find({ collection: 'variants', where, req, depth: 0, pagination: false, select: { sku: true } })
        const sales = docs.length ? await req.payload.count({ collection: 'orders', where: { 'lines.variant': { in: docs.map((variant) => variant.id) } }, req }) : undefined
        if (sales?.totalDocs) throw new APIError('This product has orders. Hide it instead.', 409, null, true)
        await takeTurn(req.payload, req, 'variants')
        // Straight to the database: the variants' own hook would refuse to delete the last one.
        await req.payload.db.deleteMany({ collection: 'variants', where, req })
      },
    ],
  },
  fields: [
    { name: 'title', type: 'text', required: true },
    {
      name: 'slug',
      type: 'text',
      required: true,
      unique: true,
      admin: { description: 'The end of the page address: lowercase letters, numbers and single hyphens.' },
      validate: (value: unknown) => (typeof value === 'string' && slugShape.test(value)) || 'Use lowercase letters, numbers and single hyphens.',
    },
    { name: 'description', type: 'textarea' },
    { name: 'photos', type: 'upload', relationTo: 'media', hasMany: true, admin: { description: 'The first one is shown in the list.' } },
    { name: 'forSale', type: 'checkbox', defaultValue: false },
    {
      name: 'options',
      type: 'array',
      maxRows: MAX_OPTIONS,
      admin: {
        description: 'For example Size with A4 and A3. Saving makes a variant for each combination. Renaming a name or value, beyond capitals and spaces, makes new variants and switches the old ones off.',
      },
      fields: [
        { name: 'name', type: 'text', required: true, hooks: { beforeValidate: [trimmed] } },
        { name: 'values', type: 'text', hasMany: true, required: true, hooks: { beforeValidate: [trimmed] } },
      ],
    },
    {
      name: 'newVariantPrice',
      label: 'Price for new variants',
      type: 'number',
      required: true,
      access: { read: isAdmin },
      admin: { components: price(LOWEST_PRICE), description: 'Copied to each variant when it is made. To change a price, edit the variant.' },
      validate: wholeNumber(LOWEST_PRICE),
    },
    {
      name: 'variants',
      type: 'join',
      collection: 'variants',
      on: 'product',
      defaultLimit: 0,
      admin: { components: { Field: variantGrid(LOWEST_PRICE) } },
    },
  ],
}

/** A product as a shopper may see it: the variants that are switched on, in option order, without `totalStock`, with photos loaded. */
export type ShopProduct = { product: Product; variants: Variant[] }

// The Local API skips access rules and stops at ten records unless told otherwise.
async function inShop(payload: BasePayload, where: Where): Promise<ShopProduct[]> {
  const shopper = { overrideAccess: false, pagination: false, depth: 1 } as const
  const { docs: found } = await payload.find({ collection: 'products', where, joins: false, ...shopper })
  if (!found.length) return []
  const { docs } = await payload.find({ collection: 'variants', where: { product: { in: found.map((product) => product.id) } }, populate: { products: { slug: true } }, ...shopper })
  const byProduct = Map.groupBy(docs, (variant) => (typeof variant.product === 'string' ? variant.product : variant.product.id))
  return found.flatMap((product) => {
    const order = combinations(product.options).map(optionKey)
    const place = (variant: Variant): number => order.indexOf(optionKey(variant.options ?? []))
    const variants = byProduct.get(product.id)?.sort((a, b) => place(a) - place(b))
    return variants ? [{ product, variants }] : []
  })
}

/** Every product for sale that has a variant switched on, sold-out ones included. Throws if the database fails. */
export function listProducts(payload: BasePayload): Promise<ShopProduct[]> {
  return inShop(payload, {})
}

/** The product with this slug, or null when a shopper may not see it or it does not exist. Throws if the database fails. */
export async function findProduct(payload: BasePayload, slug: string): Promise<ShopProduct | null> {
  return (await inShop(payload, { slug: { equals: slug } }))[0] ?? null
}

/** The picture for a variant: its own, or else the product's first. Null when there is neither, or photos are not loaded. */
export function photoOf(product: Product, variant?: Variant): Media | null {
  const photo = variant?.photo || product.photos?.[0]
  return typeof photo === 'object' ? photo : null
}

/** A stored amount as decimal text in the store's currency, for example 1805 as "18.05". Not every currency has two decimals. */
export function decimalPrice(amount: number): string {
  return priceText(amount, currencyDecimals(env.CURRENCY))
}

/** A stored amount as shoppers see it, for example "$18.05". */
export function formatPrice(amount: number): string {
  return moneyText(amount, env.CURRENCY)
}
