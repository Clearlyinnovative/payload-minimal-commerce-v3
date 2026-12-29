// The sitemap: the home page and every product in the shop.
import config from '@payload-config'
import type { MetadataRoute } from 'next'
import { getPayload } from 'payload'
import { env } from '@/env'
import { listProducts } from '@/store/products'

// Without this, Next builds the sitemap once and hidden products stay in it.
export const dynamic = 'force-dynamic'

/** Lists the pages a shopper may see now. Throws if the database fails. */
export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const products = await listProducts(await getPayload({ config }))
  return [{ url: env.SITE_URL }, ...products.map(({ product }) => ({ url: `${env.SITE_URL}/products/${product.slug}`, lastModified: product.updatedAt }))]
}
