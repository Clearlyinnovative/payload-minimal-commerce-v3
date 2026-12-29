// What can be bought. The store makes a variant for each combination of a product's options; admins edit price, stock and SKU.
import { sql } from '@payloadcms/db-postgres'
import { APIError, type BasePayload, type CollectionConfig, type PayloadRequest, type Where } from 'payload'
import { z } from 'zod'
import { price } from '../admin/config'
import { isAdmin } from '../collections/admins'
import type { Product, Variant } from '../payload-types'
import { dbFor, oneEditAtATime, takeTurn, type Req } from './db'
import { wholeNumber } from './schemas'
import { countLeft } from './stock'

/** The name of the only variant of a product without options. */
export const DEFAULT_NAME = 'Default'
/** The most options one product can have. */
export const MAX_OPTIONS = 3
/** The most variants one product's options can make. */
const MAX_COMBINATIONS = 100
/** The lowest price of a variant, in the smallest unit: 0.50 is the least Stripe charges in usd. Other currencies differ. */
export const LOWEST_PRICE = 50

/** A variant as people read it: the product's title, with the variant's name unless it is the only one. */
export const itemName = (title: string, variantName: string): string => (variantName === DEFAULT_NAME ? title : `${title}, ${variantName}`)

/** One value of one option, and its place in that option, counted from 1. */
export type Choice = { name: string; value: string; position: number }

const comparable = (text: string): string => text.trim().toLowerCase()

/** Names a combination so that capitals, outer spaces and the order of the options make no difference. Takes its option values. */
export function optionKey(choices: readonly { name: string; value: string }[]): string {
  return choices.length ? JSON.stringify(choices.map(({ name, value }) => [comparable(name), comparable(value)]).sort()) : 'default'
}

/** Every combination of a product's options, in option order. A product without options has one, empty, combination. */
export function combinations(options: Product['options']): Choice[][] {
  return (options ?? []).reduce<Choice[][]>(
    (rows, { name, values }) => rows.flatMap((row) => values.map((value, index) => [...row, { name, value, position: index + 1 }])),
    [[]],
  )
}

const optionRows = z.array(z.object({ name: z.string().nullish(), values: z.array(z.string()).nullish() }))
const repeats = (texts: string[]): boolean => new Set(texts.map(comparable)).size < texts.length

/** Checks a product's options. Takes the raw field value. Returns the sentence the owner reads, or nothing when they are fine. */
export function optionsProblem(value: unknown): string | undefined {
  const { data: options } = optionRows.safeParse(value ?? [])
  if (!options) return // Payload's own checks of the rows report this.
  if (options.length > MAX_OPTIONS) return `A product can have at most ${MAX_OPTIONS} options.`
  const names = options.map(({ name }) => name?.trim() ?? '')
  if (names.includes('')) return 'Give every option a name.'
  if (repeats(names)) return 'Two options have the same name.'
  const lists = options.map(({ values }) => values ?? [])
  if (lists.some((values) => !values.length || values.some((text) => !text.trim()))) return 'Give every option at least one value, and leave none empty.'
  if (lists.some(repeats)) return 'An option has the same value twice.'
  const count = lists.reduce((total, values) => total * values.length, 1)
  if (count > MAX_COMBINATIONS) return `These options make ${count} combinations. The most is ${MAX_COMBINATIONS}.`
}

// Capitals without accents, with every run of other characters turned into one "-".
const skuPart = (text: string): string => text.normalize('NFKD').replace(/\p{M}/gu, '').toUpperCase().replace(/[^A-Z0-9._]+/g, '-').replace(/^-|-$/g, '')

/**
 * Suggests a free SKU from the product's slug and the values, for example BLUE-PRINT-A3-BLACK, with -2, -3 if taken.
 * A value that leaves nothing, such as non-Latin letters, is replaced by its position. `ownId` is a variant that may keep it.
 * The SKU is certain to stay free only while the caller's transaction holds the variants turn.
 * Throws if the database fails.
 */
export async function suggestSku(payload: BasePayload, req: Req, slug: string, choices: Choice[], ownId?: string): Promise<string> {
  const base = [skuPart(slug), ...choices.map(({ value, position }) => skuPart(value) || String(position))].join('-')
  for (let number = 1; ; number++) {
    const end = number === 1 ? '' : `-${number}`
    const sku = base.slice(0, 64 - end.length).replace(/-$/, '') + end
    const where: Where = { and: [{ sku: { equals: sku } }, ...(ownId ? [{ id: { not_equals: ownId } }] : [])] }
    if (!(await payload.count({ collection: 'variants', where, req })).totalDocs) return sku
  }
}

/**
 * Brings a saved product's variants in line with its options, inside the save's transaction.
 * Makes the missing ones with stock 0, switches off those whose combination is gone, switches on the old ones whose combination this
 * save brought back, and refreshes names. Takes the options from before the save, or nothing for a new product.
 * Call it inside the save's transaction after the product's row is written: the product's turn, taken before the save, holds buyers off.
 * Throws if a variant cannot be saved, which undoes the save.
 */
export async function syncVariants(req: PayloadRequest, productId: string, before?: Product['options']): Promise<void> {
  const { payload } = req
  // The same lock as an edit of one variant, so that two saves cannot pick the same SKU or undo each other.
  await takeTurn(payload, req, 'variants')
  // Read whole: with `select`, Payload returned no values inside `options`.
  const product = await payload.findByID({ collection: 'products', id: productId, req, depth: 0, joins: false })
  const wanted = new Map(combinations(product.options).map((choices) => [optionKey(choices), choices]))
  const had = before === undefined ? undefined : new Set(combinations(before).map(optionKey))
  const { docs } = await payload.find({ collection: 'variants', where: { product: { equals: productId } }, req, depth: 0, pagination: false, select: { options: true, name: true, active: true } })
  const describe = (choices: Choice[]) => ({
    options: choices.map(({ name, value }) => ({ name, value })),
    name: choices.map(({ value }) => value).join(' / ') || DEFAULT_NAME,
  })

  for (const variant of docs) {
    const key = optionKey(variant.options ?? [])
    const choices = wanted.get(key)
    wanted.delete(key)
    const data: Partial<Variant> = {}
    if (!choices) {
      if (variant.active) data.active = false
    } else {
      // Only a combination that this save brought back is switched on. Otherwise the owner's own choice stays.
      if (had && !had.has(key) && !variant.active) data.active = true
      const now = describe(choices)
      const was = (variant.options ?? []).map(({ name, value }) => ({ name, value }))
      if (JSON.stringify([was, variant.name]) !== JSON.stringify([now.options, now.name])) Object.assign(data, now)
    }
    if (Object.keys(data).length) await payload.update({ collection: 'variants', id: variant.id, req, depth: 0, data })
  }

  for (const [key, choices] of wanted) {
    const sku = await suggestSku(payload, req, product.slug, choices)
    const data = { product: productId, ...describe(choices), optionKey: key, sku, price: product.newVariantPrice, totalStock: 0, active: true }
    await payload.create({ collection: 'variants', req, depth: 0, data })
  }
}

const skuShape = /^[A-Z0-9._-]{1,64}$/
const activeData = z.object({ product: z.string(), options: z.array(z.object({ name: z.string(), value: z.string() })).nullish() })
// Shoppers see a variant only while it is switched on and its product is for sale.
const onSale: Where = { and: [{ active: { equals: true } }, { 'product.forSale': { equals: true } }] }
// Only the store sets these. The Local API skips this rule.
const locked = { update: () => false }

/**
 * One thing that can be bought: a product in one combination of its options. Price is in the currency's smallest unit.
 * The store makes them and nobody creates them through the API. The public reads those switched on whose product is
 * for sale, without `totalStock`. One with orders, or a product's last, cannot be deleted.
 */
export const variants: CollectionConfig = {
  slug: 'variants',
  // Reached from its product, not from the menu.
  admin: { group: false, useAsTitle: 'name', defaultColumns: ['name', 'sku', 'price', 'totalStock', 'left', 'active'] },
  defaultSort: 'createdAt',
  // One at a time, so that one request cannot delete several past the last-variant check.
  disableBulkDelete: true,
  indexes: [{ fields: ['product', 'optionKey'], unique: true }],
  access: {
    // A new object each time, because Payload adds to the filter it gets.
    read: ({ req }) => isAdmin({ req }) || structuredClone(onSale),
    create: () => false,
    update: isAdmin,
    delete: isAdmin,
  },
  hooks: {
    beforeOperation: [oneEditAtATime],
    beforeDelete: [
      async ({ req, id }) => {
        await takeTurn(req.payload, req, 'products')
        const db = await dbFor(req.payload, req)
        // The product first, as when selling, so nobody buys this between the check and the delete and nothing deadlocks.
        const { rows } = await db.execute(sql`SELECT id FROM products WHERE id = (SELECT product_id FROM variants WHERE id = ${id}) FOR UPDATE`)
        await takeTurn(req.payload, req, 'variants')
        const sales = await req.payload.count({ collection: 'orders', where: { 'lines.variant': { equals: id } }, req })
        if (sales.totalDocs) throw new APIError('This variant has orders. Switch it off instead.', 409, null, true)
        const siblings = await req.payload.count({ collection: 'variants', where: { product: { equals: rows[0]?.['id'] } }, req })
        if (siblings.totalDocs <= 1) throw new APIError('A product needs at least one variant. Switch it off instead.', 409, null, true)
      },
    ],
  },
  fields: [
    // First, because the grid's Add photo button opens this form.
    { name: 'photo', type: 'upload', relationTo: 'media', admin: { description: "Optional. Without one, the product's first photo is shown." } },
    { name: 'product', type: 'relationship', relationTo: 'products', required: true, index: true, access: locked },
    {
      name: 'options',
      type: 'array',
      access: locked,
      admin: { readOnly: true, description: "Set by the store from the product's options." },
      fields: [
        { name: 'name', type: 'text', required: true },
        { name: 'value', type: 'text', required: true },
      ],
    },
    { name: 'name', type: 'text', required: true, access: locked },
    { name: 'optionKey', type: 'text', required: true, hidden: true, access: locked },
    {
      name: 'sku',
      label: 'SKU',
      type: 'text',
      required: true,
      unique: true,
      admin: { description: 'Your own code for this variant. Letters, digits, dots, underscores and hyphens.' },
      hooks: { beforeValidate: [({ value }) => (typeof value === 'string' ? value.trim().toUpperCase() : value)] },
      // The admin form checks what was typed, before the hook above has run.
      validate: (value: unknown) => (typeof value === 'string' && skuShape.test(value.trim().toUpperCase())) || 'Use 1 to 64 letters, digits, dots, underscores or hyphens.',
    },
    { name: 'price', type: 'number', required: true, admin: { components: price(LOWEST_PRICE), description: 'What a shopper pays.' }, validate: wholeNumber(LOWEST_PRICE) },
    { name: 'totalStock', label: 'Total stock', type: 'number', required: true, access: { read: isAdmin }, admin: { description: 'How many you have to sell in all, sold ones included.' }, validate: wholeNumber(0) },
    {
      name: 'left',
      type: 'number',
      virtual: true,
      admin: { readOnly: true, description: 'Counted from the total stock and the orders.' },
      // `req` carries the open transaction, so counting uses its connection and never waits for a second one.
      hooks: {
        afterRead: [
          ({ originalDoc, data, req }) => {
            const id: string | undefined = originalDoc?.id ?? data?.id
            return id === undefined ? null : countLeft(req.payload, req, id)
          },
        ],
      },
    },
    {
      name: 'active',
      type: 'checkbox',
      defaultValue: true,
      admin: { description: 'Switch off to stop selling this variant.' },
      // A combination the product no longer has would be on sale with no way to choose it.
      validate: async (value: unknown, { data, req }) => {
        const variant = activeData.safeParse(data).data
        if (value !== true || !variant) return true
        const product = await req.payload.findByID({ collection: 'products', id: variant.product, req, depth: 0, joins: false })
        const key = optionKey(variant.options ?? [])
        return combinations(product.options).some((choices) => optionKey(choices) === key) || "The product's options no longer have this combination."
      },
    },
  ],
}
