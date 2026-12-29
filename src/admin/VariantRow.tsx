// One row of the price and stock grid: the inputs show what was typed, or else the saved value.
'use client'

import type { PriceSettings } from './config'
import { priceText } from './price-input'
import type { Draft, Errors, Field, Row } from './variant-changes'

type Props = Pick<PriceSettings, 'decimals'> & {
  variant: Row
  draft: Draft
  errors: Errors
  /** Takes the field and what was typed. */
  onType: <F extends Field>(field: F, value: Draft[F]) => void
  /** Called when a text input is left. */
  onLeave: (field: Field) => void
  /** Opens the variant itself, where its photo is chosen. */
  onOpen: () => void
}

/** A table row with the variant's photo, and labelled inputs for SKU, price, total stock and active, each with its own message. */
export function VariantRow({ variant, draft, errors, decimals, onType, onLeave, onOpen }: Props) {
  const errorId = (field: Field | 'row') => `grid-${variant.id}-${field}`
  const message = (field: Field | 'row') =>
    errors[field] && (
      <p className="admin-error" id={errorId(field)} role="alert">
        {errors[field]}
      </p>
    )
  // What ties an input to its message.
  const described = (field: Field) => ({ 'aria-invalid': Boolean(errors[field]), 'aria-describedby': errors[field] ? errorId(field) : undefined })
  const textInput = (field: 'sku' | 'price' | 'totalStock', label: string, saved: string, mode: 'text' | 'decimal' | 'numeric') => (
    <td data-label={label}>
      <input
        type="text"
        inputMode={mode}
        autoComplete="off"
        spellCheck={false}
        aria-label={`${label}, ${variant.name}`}
        value={draft[field] ?? saved}
        onChange={(event) => onType(field, event.target.value)}
        onBlur={() => onLeave(field)}
        {...described(field)}
      />
      {message(field)}
    </td>
  )

  return (
    <tr>
      <td data-label="Photo">
        <button type="button" className="variant-grid__photo" aria-label={`${variant.photo?.url ? 'Change' : 'Add'} photo, ${variant.name}`} onClick={onOpen}>
          {variant.photo?.url ? <img src={variant.photo.url} alt="" loading="lazy" /> : 'Add photo'}
        </button>
      </td>
      <th scope="row">
        {variant.name}
        {message('row')}
      </th>
      {textInput('sku', 'SKU', variant.sku, 'text')}
      {textInput('price', 'Price', priceText(variant.price, decimals), decimals ? 'decimal' : 'numeric')}
      {textInput('totalStock', 'Total stock', String(variant.totalStock), 'numeric')}
      <td data-label="Left">{variant.left}</td>
      <td data-label="Active">
        <input type="checkbox" aria-label={`Active, ${variant.name}`} checked={draft.active ?? Boolean(variant.active)} onChange={(event) => onType('active', event.target.checked)} {...described('active')} />
        {message('active')}
      </td>
      <td>
        <button type="button" className="variant-grid__open" aria-label={`Open ${variant.name}`} onClick={onOpen}>
          Open
        </button>
      </td>
    </tr>
  )
}
