import { randomUUID } from 'node:crypto'
import config from '@payload-config'
import { getPayload } from 'payload'
import sharp from 'sharp'
import * as rest from '@/app/(payload)/api/[...slug]/route'
import { POST as buyRoute } from '@/app/(shop)/buy/route'
import { GET as cancelRoute } from '@/app/(shop)/cancel/route'
import { POST as messageRoute } from '@/app/(shop)/stripe-webhook/route'
import type { Order, Product, Variant } from '@/payload-types'
import { fakeStripe, signedMessage } from './fake-stripe'

const site = 'http://localhost:3000'
export const payload = await getPayload({ config })

/** Runs a list of jobs at the same time. */
export const together = <T>(count: number, job: (i: number) => Promise<T>): Promise<T[]> => Promise.all(Array.from({ length: count }, (_, i) => job(i)))
export const pause = (ms: number): Promise<void> => new Promise((done) => setTimeout(done, ms))

/** A slug short enough to leave room in a SKU for option values. */
export const shortSlug = (): string => `p-${randomUUID().slice(0, 8)}`
export const variantsOf = async (product: string): Promise<Variant[]> =>
  (await payload.find({ collection: 'variants', where: { product: { equals: product } }, sort: 'id', limit: 0, depth: 0 })).docs
/** The variant with this name, for example "A3 / Black". */
export async function variantNamed(product: string, name: string): Promise<Variant> {
  const variant = (await variantsOf(product)).find((v) => v.name === name)
  if (!variant) throw new Error(`No variant called ${name}`)
  return variant
}
export const editVariant = (id: string, data: Partial<Variant>): Promise<Variant> => payload.update({ collection: 'variants', id, data, depth: 0 })

type Extra = Partial<Pick<Product, 'title' | 'slug' | 'description' | 'forSale' | 'photos' | 'options'>> & { price?: number }
/** Makes a product, then sets the price and stock of its first variant, which is its only one when there are no options. */
export async function makeProduct(totalStock: number, { price = 2500, ...extra }: Extra = {}): Promise<{ product: Product; variant: Variant; sku: string }> {
  const product = await payload.create({ collection: 'products', depth: 0, data: { title: 'Print', slug: randomUUID(), newVariantPrice: price, forSale: true, ...extra } })
  const [made] = await variantsOf(product.id)
  if (!made) throw new Error('The store made no variant')
  const variant = await editVariant(made.id, { price, totalStock })
  return { product, variant, sku: variant.sku }
}
/** Uploads a navy square and returns its id. */
export async function makePhoto(name = 'square.png'): Promise<string> {
  const data = await sharp({ create: { width: 300, height: 300, channels: 3, background: 'navy' } }).png().toBuffer()
  return (await payload.create({ collection: 'media', data: { alt: 'A navy square' }, file: { data, mimetype: 'image/png', name, size: data.length } })).id
}
export const leftOf = async (variant: string): Promise<number | null | undefined> => (await payload.findByID({ collection: 'variants', id: variant })).left
export const ordersOf = async (variant: string): Promise<Order[]> =>
  (await payload.find({ collection: 'orders', where: { 'lines.variant': { equals: variant } }, sort: 'id', limit: 0, depth: 0 })).docs

/** Presses Buy. `reference` is the Stripe session id when it worked. */
export async function buy(variant: unknown, quantity: unknown = 1, extra: object = {}): Promise<{ status: number; error?: string; reference: string }> {
  const response = await buyRoute(new Request(`${site}/buy`, { method: 'POST', body: JSON.stringify({ variant, quantity, ...extra }) }))
  const body = (await response.json()) as { url?: string; error?: string }
  return { status: response.status, error: body.error, reference: body.url?.split('/').at(-1) ?? '' }
}
/** Follows the "back to the store" link that was given to Stripe. */
export const backOut = (reference: string): Promise<Response> => cancelRoute(new Request(fakeStripe.sessions.get(reference)?.params['cancel_url'] ?? `${site}/cancel`))
export const cancelWith = (code: string): Promise<Response> => cancelRoute(new Request(`${site}/cancel?code=${code}`))
/** Delivers a signed Stripe message. */
export const deliver = (type: string, reference: string, extra: object = {}, secret?: string): Promise<Response> => messageRoute(signedMessage(type, reference, extra, secret))
export const PAID = 'checkout.session.completed'
export const EXPIRED = 'checkout.session.expired'

type Method = 'GET' | 'POST' | 'PATCH' | 'DELETE'
/** Calls Payload's own REST API, as the public unless a header is given. */
export async function api(method: Method, path: string, body?: unknown, authorization = ''): Promise<{ status: number; body: Record<string, unknown> }> {
  const url = new URL(`${site}/api/${path}`)
  const response = await rest[method](
    new Request(url, { method, body: body === undefined ? undefined : JSON.stringify(body), headers: { 'content-type': 'application/json', ...(authorization && { authorization }) } }),
    { params: Promise.resolve({ slug: url.pathname.replace('/api/', '').split('/') }) },
  )
  return { status: response.status, body: (await response.json()) as Record<string, unknown> }
}
/** Creates an admin and returns the header that signs them in. */
export async function adminHeader(): Promise<string> {
  const data = { email: `${randomUUID()}@example.com`, password: 'test-password' }
  await payload.create({ collection: 'admins', data })
  return `JWT ${(await payload.login({ collection: 'admins', data })).token}`
}
