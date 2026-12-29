// Product data for search engines.
import { env } from '../env'
import type { Variant } from '../payload-types'
import { decimalPrice, photoOf, type ShopProduct } from './products'
import { DEFAULT_NAME } from './variants'

// The option names schema.org has a property for.
const known = ['size', 'color', 'material', 'pattern']

/**
 * The product data Google reads, as escaped JSON without the script tag: a Product, or a ProductGroup of its variants.
 * Takes a product from `findProduct`. A variant without any photo is left out, because Google requires an image.
 * Returns null when none has one.
 */
export function productMarkup({ product, variants }: ShopProduct): string | null {
  const page = `${env.SITE_URL}/products/${product.slug}`
  const description = product.description ?? undefined
  const single = variants.length === 1 && variants[0]?.name === DEFAULT_NAME
  const item = (variant: Variant) => {
    const photo = photoOf(product, variant)?.url
    if (!photo) return []
    const properties = (variant.options ?? []).flatMap(({ name, value }) => (known.includes(name.toLowerCase()) ? [[name.toLowerCase(), value]] : []))
    const offers = {
      '@type': 'Offer',
      url: single ? page : `${page}?variant=${variant.sku}`,
      price: decimalPrice(variant.price),
      priceCurrency: env.CURRENCY.toUpperCase(),
      availability: `https://schema.org/${variant.left ? 'InStock' : 'OutOfStock'}`,
    }
    const name = single ? product.title : `${product.title}, ${variant.name}`
    // Payload's photo addresses may be relative. Google needs full ones.
    return [{ '@type': 'Product', name, sku: variant.sku, image: [new URL(photo, env.SITE_URL).href], ...Object.fromEntries(properties), offers }]
  }
  const items = variants.flatMap(item)
  if (!items.length) return null
  const variesBy = (product.options ?? []).map(({ name }) => name.toLowerCase()).filter((name) => known.includes(name))
  const data = single
    ? { '@context': 'https://schema.org', description, ...items[0] }
    : {
        '@context': 'https://schema.org',
        '@type': 'ProductGroup',
        productGroupID: product.id,
        name: product.title,
        description,
        url: page,
        variesBy: variesBy.length ? variesBy.map((name) => `https://schema.org/${name}`) : undefined,
        hasVariant: items,
      }
  // The owner types titles and descriptions. Escaping "<" keeps "</script>" in them from ending the tag.
  return JSON.stringify(data).replaceAll('<', '\\u003c')
}
