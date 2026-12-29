// The cart page. Only the browser knows what is in the cart, so the server sends everything the shop sells, as the list
// page reads it, and the browser picks out the cart's rows. That suits a small catalogue, and needs no route of its own.
import config from '@payload-config'
import type { Metadata } from 'next'
import { getPayload } from 'payload'
import { env } from '@/env'
import { listProducts } from '@/store/products'
import { itemName } from '@/store/variants'
import { CartView } from './cart-view'

/** The page's title in the browser tab. */
export const metadata: Metadata = { title: 'Your cart' }

// Prices and stock change at any moment, so the page is made on each request.
export const dynamic = 'force-dynamic'

/** The cart, with today's prices and stock. Throws if the database fails. */
export default async function CartPage() {
  const products = await listProducts(await getPayload({ config }))
  const items = products.flatMap(({ product, variants }) =>
    variants.map((variant) => ({ id: variant.id, label: itemName(product.title, variant.name), price: variant.price, left: variant.left ?? 0 })),
  )
  return (
    <CartView items={items} currency={env.CURRENCY}>
      <noscript>
        <p>The cart needs JavaScript. Switch it on to see your cart and check out.</p>
      </noscript>
    </CartView>
  )
}
