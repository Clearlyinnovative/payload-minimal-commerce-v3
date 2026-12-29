// Every amount an owner sees in the admin is written as money. The database holds cents.
import type { Field } from 'payload'
import { expect, test } from 'vitest'
import { payload } from './helpers'

const amounts = ['price', 'newVariantPrice', 'unitPrice', 'total']

// The number fields of a collection that hold an amount, those inside its lists included.
const amountFields = (fields: Field[]): Extract<Field, { type: 'number' }>[] =>
  fields.flatMap((field) => {
    if (field.type === 'array') return amountFields(field.fields)
    return field.type === 'number' && amounts.includes(field.name) ? [field] : []
  })

test('amounts use the price control on their page and in lists', () => {
  const found = (['products', 'variants', 'orders'] as const).flatMap((slug) => amountFields(payload.collections[slug].config.fields))
  expect(found.map(({ name }) => name).toSorted()).toEqual(amounts.toSorted())
  for (const { name, admin } of found) {
    expect(admin?.components, name).toMatchObject({ Field: { path: '/admin/PriceField#PriceField' }, Cell: { path: '/admin/PriceField#PriceCell' } })
  }
})
