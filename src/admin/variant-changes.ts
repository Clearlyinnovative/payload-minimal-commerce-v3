// The grid's sums, without any screen: what a row's typing changes, and where a variant stands in option order.
import type { Media, Variant } from '../payload-types'
import type { PriceSettings } from './config'
import { priceText, readPrice } from './price-input'

/** A variant as the grid holds it: the saved values, and the address of its own photo when it has one. */
export type Row = Pick<Variant, 'id' | 'name' | 'sku' | 'price' | 'totalStock' | 'left' | 'active' | 'options'> & { photo?: Pick<Media, 'url'> | null }

/** What the owner has typed in one row and not saved. A missing key means untouched. */
export type Draft = { sku?: string; price?: string; totalStock?: string; active?: boolean }

/** A field the owner can change. */
export type Field = keyof Draft

/** The messages of one row, by field. `row` is for a message that belongs to no field. */
export type Errors = Partial<Record<Field | 'row', string>>

/**
 * Compares a row's typing with its saved values. Returns the changed values to send, in stored form, and the messages for
 * typing that cannot be sent. `count` is the number of changes, unreadable ones included.
 */
export function changesOf(saved: Row, draft: Draft, { decimals, min }: Pick<PriceSettings, 'decimals' | 'min'>) {
  const data: Partial<Pick<Row, 'sku' | 'price' | 'totalStock' | 'active'>> = {}
  const errors: Errors = {}
  if (draft.sku !== undefined && draft.sku.trim().toUpperCase() !== saved.sku) data.sku = draft.sku.trim()
  if (draft.price !== undefined && draft.price !== priceText(saved.price, decimals)) {
    const { amount, problem } = readPrice(draft.price, decimals, min)
    if (problem) errors.price = problem
    else if (amount !== saved.price) data.price = amount
  }
  if (draft.totalStock !== undefined) {
    const text = draft.totalStock.trim()
    const stock = /^\d+$/.test(text) ? Number(text) : Number.NaN
    if (!Number.isSafeInteger(stock)) errors.totalStock = 'Type a whole number, 0 or more.'
    else if (stock !== saved.totalStock) data.totalStock = stock
  }
  if (draft.active !== undefined && draft.active !== Boolean(saved.active)) data.active = draft.active
  return { data, errors, count: Object.keys(data).length + Object.keys(errors).length }
}

const comparable = (text: string): string => text.trim().toLowerCase()

/**
 * A number that sorts variants the way the product lists its option values: A4, A3, A2 stays in that order.
 * Takes the product's saved options and the variant's. A combination the product no longer has goes last.
 */
export function optionPosition(options: { name: string; values: string[] }[], chosen: Row['options']): number {
  let position = 0
  for (const { name, values } of options) {
    const value = chosen?.find((choice) => comparable(choice.name) === comparable(name))?.value
    const index = values.findIndex((candidate) => value !== undefined && comparable(candidate) === comparable(value))
    if (index < 0) return Number.MAX_SAFE_INTEGER
    position = position * values.length + index
  }
  return (chosen?.length ?? 0) === options.length ? position : Number.MAX_SAFE_INTEGER
}
