// How a product's price reads when its variants may cost different amounts.
import type { Variant } from '@/payload-types'
import { formatPrice } from '@/store/products'

/** "$18.00", or "From $18.00" when the variants differ. Takes the variants a shopper may see, at least one. Server only. */
export function priceLabel(variants: Variant[]): string {
  const prices = variants.map((variant) => variant.price)
  const lowest = Math.min(...prices)
  return `${prices.some((price) => price !== lowest) ? 'From ' : ''}${formatPrice(lowest)}`
}
