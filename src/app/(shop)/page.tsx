// The list of everything in the shop.
import config from '@payload-config'
import Link from 'next/link'
import { getPayload } from 'payload'
import { listProducts, photoOf } from '@/store/products'
import { Photo } from './photo'
import { priceLabel } from './products/price'

// Stock and visibility change at any moment, so the page is made on each request.
export const dynamic = 'force-dynamic'

/** The list page: photo, title and price of each product, and "Sold out" when every variant is. Throws if the database fails. */
export default async function ListPage() {
  const products = await listProducts(await getPayload({ config }))
  return (
    <>
      <h1>Prints</h1>
      {products.length === 0 && <p>Nothing is for sale right now.</p>}
      <ul className="grid">
        {products.map(({ product, variants }) => (
          <li key={product.id}>
            <Link className="card" href={`/products/${product.slug}`}>
              <Photo photo={photoOf(product)} lazy />
              <h2>{product.title}</h2>
              <p className="price">{priceLabel(variants)}</p>
              {variants.every((variant) => !variant.left) && <p className="sold-out">Sold out</p>}
            </Link>
          </li>
        ))}
      </ul>
    </>
  )
}
