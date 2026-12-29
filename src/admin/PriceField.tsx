// The admin's price field: the owner types 18.00 and the form holds 1800. Lists show $18.00.
'use client'

import { DefaultCell, FieldDescription, FieldLabel, useField } from '@payloadcms/ui'
import type { DefaultCellComponentProps, NumberFieldClient, NumberFieldClientProps } from 'payload'
import { useCallback, useRef, useState } from 'react'
import type { PriceSettings } from './config'
import './admin.css'
import { moneyText, priceText, readPrice } from './price-input'

/** Payload's list cell for a price. Payload's own cell draws it, so it is a link where the others are. */
export function PriceCell({ currency, cellData, ...cell }: DefaultCellComponentProps<NumberFieldClient> & PriceSettings) {
  return <DefaultCell {...cell} cellData={typeof cellData === 'number' ? moneyText(cellData, currency) : cellData} />
}

/**
 * Payload's field component for a price. One that cannot be changed is written as money. Text that cannot be read is kept on screen and puts NaN in the form,
 * which every check refuses. Never put the text itself in the form: Payload would read "18,00" as 18.
 */
export function PriceField({ field, path: ownPath, readOnly, currency, decimals, min }: NumberFieldClientProps & PriceSettings) {
  const [typed, setTyped] = useState<string | null>(null)
  const [focused, setFocused] = useState(false)
  const problem = typed === null ? undefined : readPrice(typed, decimals, min).problem
  // The form keeps the check it was given, so the check reads the latest problem from a ref.
  const latest = useRef(problem)
  latest.current = problem
  const missing = readPrice('', decimals, min).problem ?? ''
  const usable = (value: unknown): boolean => typeof value === 'number' && value >= min
  const validate = useCallback((value: unknown) => latest.current ?? ((typeof value === 'number' && value >= min) || missing), [min, missing])
  const { value, setValue, path, showError, errorMessage, disabled, formSubmitted } = useField<number>({ potentiallyStalePath: ownPath, validate })

  // Payload's own message counts in cents, so it is shown only for a price that was typed properly.
  const error = problem && (!focused || formSubmitted) ? problem : showError ? (usable(value) ? errorMessage : (problem ?? missing)) : undefined
  const id = `field-${path.replace(/\./g, '__')}`

  return (
    <div className={`field-type number price-field${error ? ' error' : ''}`}>
      <FieldLabel label={field.label} path={path} required={field.required} />
      <input
        id={id}
        type="text"
        inputMode={decimals ? 'decimal' : 'numeric'}
        autoComplete="off"
        value={typed ?? (readOnly && typeof value === 'number' ? moneyText(value, currency) : priceText(value, decimals))}
        readOnly={readOnly || disabled}
        aria-invalid={Boolean(error)}
        aria-describedby={error ? `${id}-error` : undefined}
        onFocus={() => setFocused(true)}
        onBlur={() => {
          setFocused(false)
          if (!problem) setTyped(null)
        }}
        onChange={(event) => {
          const text = event.target.value
          const reading = readPrice(text, decimals, min)
          latest.current = reading.problem
          setTyped(text)
          setValue(reading.amount ?? Number.NaN)
        }}
      />
      {error && (
        <p className="admin-error" id={`${id}-error`} role="alert">
          {error}
        </p>
      )}
      <FieldDescription description={field.admin?.description} path={path} />
    </div>
  )
}
