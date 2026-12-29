// What the security audit asked for: a placeholder secret that would let anyone fake a payment, and what Payload's own API gives a stranger.
import { randomUUID } from 'node:crypto'
import { existsSync } from 'node:fs'
import path from 'node:path'
import sharp from 'sharp'
import { beforeAll, expect, test, vi } from 'vitest'
import * as rest from '@/app/(payload)/api/[...slug]/route'
import { POST as messageRoute } from '@/app/(shop)/stripe-webhook/route'
import { parseEnv } from '@/env'
import { testEnv } from './env'
import { signedMessage } from './fake-stripe'
import { PAID, adminHeader, api, buy, editVariant, makeProduct, ordersOf, payload, variantNamed } from './helpers'

let admin = ''
beforeAll(async () => { admin = await adminHeader() })

/** Calls Payload's REST API with a request of our own, for headers and bodies that `api` doesn't send. */
const call = (method: 'GET' | 'POST' | 'PATCH', address: string, init: RequestInit = {}): Promise<Response> => {
  const url = new URL(`http://localhost:3000/api/${address}`)
  return rest[method](new Request(url, { ...init, method }), { params: Promise.resolve({ slug: url.pathname.replace('/api/', '').split('/') }) })
}

test('a live key needs a real signing secret, because anyone can sign a message with the example one', () => {
  const read = (STRIPE_SECRET_KEY: string, STRIPE_WEBHOOK_SECRET: string) => () => parseEnv({ ...testEnv, STRIPE_SECRET_KEY, STRIPE_WEBHOOK_SECRET })
  for (const key of ['sk_live_x', 'rk_live_x']) {
    for (const guessable of ['whsec_...', 'whsec_', 'whsec_test', `whsec_${'.'.repeat(32)}`, 'whsec_your_webhook_secret_here', `whsec_${'a'.repeat(23)}`]) expect(read(key, guessable), guessable).toThrow('STRIPE_WEBHOOK_SECRET')
    for (const length of [24, 32, 64]) expect(read(key, `whsec_${'aB3'.repeat(22).slice(0, length)}`)).not.toThrow()
  }
  expect(read('sk_test_...', 'whsec_...')).not.toThrow()
})

test('a signed payment message that is ten minutes old changes nothing', async () => {
  const { variant } = await makeProduct(1)
  const { reference } = await buy(variant.id)
  vi.useFakeTimers({ toFake: ['Date'], now: Date.now() - 10 * 60_000 })
  const old = signedMessage(PAID, reference)
  vi.useRealTimers()
  expect((await messageRoute(old)).status).toBe(400)
  expect((await ordersOf(variant.id))[0]).toMatchObject({ status: 'pending' })
})

test('a stranger learns nothing by filtering or sorting on private fields', async () => {
  const { product, variant } = await makeProduct(7)
  for (const query of [
    `variants?where[id][equals]=${variant.id}&where[totalStock][greater_than]=0`,
    'variants?sort=totalStock',
    `products?where[id][equals]=${product.id}&where[newVariantPrice][greater_than]=0`,
    `products?where[id][equals]=${product.id}&where[variants.totalStock][greater_than]=0`,
    `products?where[id][equals]=${product.id}&joins[variants][where][totalStock][greater_than]=0`,
  ]) {
    expect((await api('GET', query)).status, query).toBe(400)
    // The same question from an admin is fine, so it is the field that was refused and not a mistake in the address.
    expect((await api('GET', query, undefined, admin)).status, query).toBe(200)
  }
})

test('a stranger cannot find a product by a variant that is switched off', async () => {
  const { product } = await makeProduct(1, { options: [{ name: 'Size', values: ['A4', 'A3'] }] })
  await editVariant((await variantNamed(product.id, 'A3')).id, { active: false })
  const query = `products?where[id][equals]=${product.id}&where[variants.active][equals]=false`
  expect((await api('GET', query)).body).not.toMatchObject({ docs: [{ id: product.id }] })
  expect((await api('GET', query, undefined, admin)).body).toMatchObject({ docs: [{ id: product.id }] })
})

test('a deep request does not load the same variants over and over', async () => {
  const { product } = await makeProduct(1)
  const { body } = await api('GET', `products/${product.id}?depth=10`)
  // The product, its variant and the variant's product are loaded. That product's own variants are not.
  expect(JSON.stringify(body).match(/"left":/g)).toHaveLength(1)
})

test('GraphQL and the picture maker of Payload are off', async () => {
  expect((await call('POST', 'graphql', { body: '{"query":"{__typename}"}', headers: { 'content-type': 'application/json' } })).status).toBe(404)
  expect((await call('GET', 'graphql-playground')).status).toBe(404)
  const picture = await call('GET', 'og?title=Anything')
  expect(picture.headers.get('content-type') ?? '').not.toContain('image/')
  expect(picture.status).toBeGreaterThanOrEqual(400)
})

test("an admin's cookie works from the store's own address only", async () => {
  const { variant } = await makeProduct(1)
  const change = (origin: string) => call('PATCH', `variants/${variant.id}`, { body: '{"totalStock":5}', headers: { 'content-type': 'application/json', cookie: `payload-token=${admin.replace('JWT ', '')}`, origin } })
  expect((await change('https://evil.example')).status).toBe(403)
  expect(await payload.findByID({ collection: 'variants', id: variant.id })).toMatchObject({ totalStock: 1 })
  expect((await change('http://localhost:3000')).status).toBe(200)
})

test('a stranger cannot upload, and an admin cannot upload a web page as a photo', async () => {
  const upload = (name: string, bytes: Uint8Array<ArrayBuffer>, authorization?: string) => {
    const body = new FormData()
    body.set('_payload', JSON.stringify({ alt: 'A square' }))
    body.set('file', new File([bytes], name, { type: 'image/png' }))
    return call('POST', 'media', { body, headers: authorization ? { authorization } : {} })
  }
  const png = new Uint8Array(await sharp({ create: { width: 10, height: 10, channels: 3, background: 'navy' } }).png().toBuffer())
  const [strange, page, good] = [`${randomUUID()}.png`, `${randomUUID()}.png`, `${randomUUID()}.png`]
  expect((await upload(strange, png)).status).toBe(403)
  expect((await upload(page, new TextEncoder().encode('<!doctype html><script>alert(1)</script>'), admin)).status).toBeGreaterThanOrEqual(400)
  expect((await upload(good, png, admin)).status).toBe(201)
  for (const name of [strange, page]) {
    expect((await payload.count({ collection: 'media', where: { filename: { equals: name } } })).totalDocs).toBe(0)
    expect(existsSync(path.resolve('media', name))).toBe(false)
  }
})
