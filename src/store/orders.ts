// Sales. Only the store's code creates or changes them, except that admins can tick "shipped".
// Each keeps its own copy of what was sold.
import { randomBytes } from 'node:crypto'
import type { CollectionBeforeOperationHook, CollectionConfig, Field } from 'payload'
import { price } from '../admin/config'
import { isAdmin } from '../collections/admins'
import { oneEditAtATime, shareTurn } from './db'

// Digits and capitals without I, L, O and U, which are easy to misread. There are 32, so every byte maps evenly.
const alphabet = '0123456789ABCDEFGHJKMNPQRSTVWXYZ'

/** A new order number, such as MC-7K2P9D4X: short enough to read out, and random. */
export function newOrderNumber(): string {
  return `MC-${Array.from(randomBytes(8), (byte) => alphabet[byte % alphabet.length]).join('')}`
}

// Saving an order writes its lines again, and Postgres then holds each line's variant until the save ends, one after the
// other. A change to several variants holds them in an order of its own, so the two could wait for each other. A share of
// the variants turn keeps such a change away, without making saves of orders wait for sales.
const keepVariantsStill: CollectionBeforeOperationHook = async ({ args, operation, req }) => {
  if (operation === 'update') await shareTurn(req.payload, req, 'variants')
  return args
}

// Only the store's own code changes a sale. The Local API skips these rules.
const locked = { update: () => false }
const text = (name: string, label?: string): Field => ({ name, label, type: 'text' })

/**
 * One sale. Amounts are in the currency's smallest unit. Lines are copies from the moment of sale, apart from the link
 * to the variant. Only admins read orders, and they can change "shipped" only. Nobody ever reads `returnCode` through the API.
 */
export const orders: CollectionConfig = {
  slug: 'orders',
  admin: { useAsTitle: 'orderNumber', defaultColumns: ['orderNumber', 'total', 'status', 'shipped', 'createdAt'] },
  access: { read: isAdmin, create: () => false, update: isAdmin, delete: () => false },
  hooks: { beforeOperation: [keepVariantsStill, oneEditAtATime] },
  fields: [
    { name: 'orderNumber', type: 'text', required: true, unique: true, access: locked },
    {
      name: 'lines',
      type: 'array',
      required: true,
      minRows: 1,
      access: locked,
      fields: [
        { name: 'variant', type: 'relationship', relationTo: 'variants', required: true },
        { name: 'sku', label: 'SKU', type: 'text', required: true },
        { name: 'title', type: 'text', required: true },
        { name: 'variantName', type: 'text', required: true },
        { name: 'unitPrice', type: 'number', required: true, admin: { components: price(0) } },
        { name: 'quantity', type: 'number', required: true },
      ],
    },
    { name: 'total', type: 'number', required: true, access: locked, admin: { components: price(0) } },
    {
      name: 'status',
      type: 'select',
      required: true,
      access: locked,
      // The labels are for the admin. `expired` covers a shopper backing out, time running out and a payment page the shopper never got.
      options: [
        { label: 'Awaiting payment', value: 'pending' },
        { label: 'Paid', value: 'paid' },
        { label: 'Not completed', value: 'expired' },
      ],
    },
    { name: 'email', type: 'text', access: locked },
    { name: 'shipping', type: 'group', access: locked, fields: [text('name'), text('line1', 'Address line 1'), text('line2', 'Address line 2'), text('city'), text('state'), text('postalCode'), text('country')] },
    { name: 'paymentReference', type: 'text', unique: true, access: locked },
    { name: 'returnCode', type: 'text', required: true, unique: true, hidden: true, access: { ...locked, read: () => false } },
    { name: 'shipped', type: 'checkbox', defaultValue: false },
  ],
}
