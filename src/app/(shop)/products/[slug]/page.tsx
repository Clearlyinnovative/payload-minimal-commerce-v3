// The page of one product. The server reads it and writes what works without JavaScript; ProductForm does the rest.
import config from '@payload-config'
import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { getPayload } from 'payload'
import { cache } from 'react'
import type { Media, Variant } from '@/payload-types'
import { findProduct, formatPrice, photoOf, type ShopProduct } from '@/store/products'
import { MAX_QUANTITY } from '@/store/schemas'
import { productMarkup } from '@/store/search'
import type { Picture } from '../../photo'
import { ProductForm, type Choice } from '../../product-form'
import { priceLabel } from '../price'

export const dynamic = 'force-dynamic'

type Args = { params: Promise<{ slug: string }>; searchParams: Promise<{ variant?: string | string[] }> }

// The metadata and the page need the same product, so it is read once per request.
const getProduct = cache(async (slug: string) => findProduct(await getPayload({ config }), slug))

// Only these reach the browser, not the whole record.
const picture = ({ url, alt, width, height }: Media): Picture => ({ url, alt, width, height })

const toChoice = ({ product }: ShopProduct, variant: Variant): Choice => {
  const own = variant.photo ? photoOf(product, variant) : null
  // Never missing for a variant a shopper may see, although the type allows it.
  const left = variant.left ?? 0
  return {
    id: variant.id,
    values: (product.options ?? []).map(({ name }) => variant.options?.find((option) => option.name === name)?.value ?? ''),
    price: formatPrice(variant.price),
    left,
    max: Math.min(MAX_QUANTITY, left),
    photo: own && picture(own),
  }
}

/** The product's own title and description for search engines. Empty for a product a shopper may not see. */
export async function generateMetadata({ params }: Args): Promise<Metadata> {
  const shop = await getProduct((await params).slug)
  if (!shop) return {}
  const { title, description } = shop.product
  return { title, description: description || `${title}, ${priceLabel(shop.variants)}.` }
}

/**
 * The product page. `?variant=<SKU>` chooses a variant in advance; one the shopper may not see is ignored, and the first
 * one that can be bought is chosen instead. Answers 404 for a product that is not in the shop.
 */
export default async function ProductPage({ params, searchParams }: Args) {
  const shop = await getProduct((await params).slug)
  if (!shop) notFound()
  const { product, variants } = shop
  const { variant: asked } = await searchParams
  const sku = typeof asked === 'string' ? asked.trim().toUpperCase() : undefined
  const start = variants.find((variant) => variant.sku === sku) ?? variants.find((variant) => variant.left) ?? variants[0]
  const choices = variants.map((variant) => toChoice(shop, variant))
  const markup = productMarkup(shop)
  return (
    <>
      {markup && <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: markup }} />}
      <p>
        <Link href="/">← All prints</Link>
      </p>
      <ProductForm
        key={product.id}
        title={product.title}
        options={(product.options ?? []).map(({ name, values }) => ({ name, values }))}
        variants={choices}
        initial={choices.find((choice) => choice.id === start?.id)?.values ?? []}
        photos={(product.photos ?? []).flatMap((photo) => (typeof photo === 'object' ? [picture(photo)] : []))}
      >
        {product.description && <p className="description">{product.description}</p>}
        <noscript>
          {/* The selects and Add to cart do nothing without JavaScript, so this list takes their place. */}
          <style>{'.chosen,.buy{display:none}'}</style>
          <h2>Prices and stock</h2>
          <ul>
            {variants.map((variant) => (
              <li key={variant.id}>
                {variants.length > 1 || product.options?.length ? `${variant.name}: ` : ''}
                {`${formatPrice(variant.price)}, ${variant.left ? `${variant.left} left` : 'Sold out'}`}
              </li>
            ))}
          </ul>
        </noscript>
      </ProductForm>
    </>
  )
}
