// Puts the two custom controls into the collection configs. Server only: it reads the store's settings,
// and passes the browser nothing but the currency, its decimals and the lowest price.
import { env } from '../env'
import { currencyDecimals } from './price-input'

/** What the config passes to the controls: the currency, its decimals and the lowest price, in the smallest unit (cents). */
export type PriceSettings = { currency: string; decimals: number; min: number }

const settings = (min: number): PriceSettings => ({ currency: env.CURRENCY, decimals: currencyDecimals(env.CURRENCY), min })

/** Shows a number field that holds the smallest unit as money, on its page and in lists. Takes the lowest price it accepts,
 * for the message while typing. The field's own `validate` is what enforces it, so keep the two the same. */
export const price = (min: number) => ({
  Field: { path: '/admin/PriceField#PriceField', clientProps: settings(min) },
  Cell: { path: '/admin/PriceField#PriceCell', clientProps: settings(min) },
})

/** The price and stock grid, in place of a product's table of variants. Takes the lowest price a variant accepts. */
export const variantGrid = (min: number) => ({ path: '/admin/VariantGrid#VariantGrid', clientProps: settings(min) })
