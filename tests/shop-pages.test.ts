// The shop's pages sell variants, and the tab remembers the checkout it left so that coming back ends it.
import { randomUUID } from 'node:crypto'
import { createRequire } from 'node:module'
import { runInNewContext } from 'node:vm'
import type { ReactNode } from 'react'
import sharp from 'sharp'
import { afterAll, afterEach, describe, expect, test, vi } from 'vitest'
import ProductPage, { generateMetadata } from '@/app/(shop)/products/[slug]/page'
import ListPage from '@/app/(shop)/page'
import ThanksPage from '@/app/(shop)/thanks/page'
import { endLeftCheckout, openCartPayment } from '@/app/(shop)/products/checkout'
import { backOut, buy, editVariant, makeProduct, payload, shortSlug, variantNamed, variantsOf } from './helpers'

vi.mock('next/navigation', () => ({
  useRouter: () => ({ refresh: () => {} }),
  notFound: () => {
    throw new Error('NOT_FOUND')
  },
}))

// react-dom ships no types, and the project does not add a package for them.
const { renderToStaticMarkup }: { renderToStaticMarkup: (node: ReactNode) => string } = createRequire(import.meta.url)('react-dom/server')

const uploaded: string[] = []
afterAll(async () => {
  for (const id of uploaded) await payload.delete({ collection: 'media', id })
})
async function photo(alt: string): Promise<string> {
  const data = await sharp({ create: { width: 40, height: 50, channels: 3, background: 'navy' } }).png().toBuffer()
  const { id } = await payload.create({ collection: 'media', data: { alt }, file: { data, mimetype: 'image/png', name: `${randomUUID()}.png`, size: data.length } })
  uploaded.push(id)
  return id
}

const page = async (slug: string, variant?: string | string[]): Promise<string> =>
  renderToStaticMarkup(await ProductPage({ params: Promise.resolve({ slug }), searchParams: Promise.resolve(variant === undefined ? {} : { variant }) }))
/** What a browser without JavaScript adds to the page, and the rest of the page. */
const noScript = (html: string): string => /<noscript>(.*?)<\/noscript>/s.exec(html)?.[1] ?? ''
const withScript = (html: string): string => html.replace(/<noscript>.*?<\/noscript>/s, '').replace(/<script.*?<\/script>/gs, '')
const chosen = (html: string): string[] => [...withScript(html).matchAll(/<option[^>]*selected=""[^>]*>([^<]*)<\/option>/g)].map((m) => m[1] ?? '')
const mainPhoto = (html: string): string => /<img[^>]*alt="([^"]*)"/.exec(html)?.[1] ?? ''

/** A print in two sizes and two frames: A4 / None $18 with 3, A4 / Oak $25 sold out, A3 / None $30 with 12, A3 / Oak switched off. */
async function framed() {
  const [first, second, oak] = [await photo('The print'), await photo('The back of the print'), await photo('The oak frame')]
  const made = await makeProduct(3, {
    price: 1800, slug: shortSlug(), title: 'Framed', description: 'On paper.', photos: [first, second],
    options: [{ name: 'Size', values: ['A4', 'A3'] }, { name: 'Frame', values: ['None', 'Oak'] }],
  })
  const id = made.product.id
  const named = (name: string) => variantNamed(id, name)
  await editVariant((await named('A4 / None')).id, { price: 1800, totalStock: 3 })
  await editVariant((await named('A4 / Oak')).id, { price: 2500, totalStock: 0, photo: oak })
  await editVariant((await named('A3 / None')).id, { price: 3000, totalStock: 12 })
  await editVariant((await named('A3 / Oak')).id, { price: 4000, totalStock: 2, active: false })
  return { product: made.product, sku: async (name: string) => (await named(name)).sku }
}

describe('the pages', () => {
  test('the list says From when prices differ, and Sold out only when every variant is', async () => {
    const { product } = await framed()
    const one = await makeProduct(0, { price: 900, slug: shortSlug(), title: 'Gone' })
    const html = renderToStaticMarkup(await ListPage())
    const card = (slug: string) => html.split('<li>').find((li) => li.includes(`/products/${slug}"`)) ?? ''
    expect(card(product.slug)).toContain('From $18.00')
    expect(card(product.slug)).not.toContain('Sold out')
    expect(card(product.slug)).toContain('alt="The print"')
    expect(card(one.product.slug)).toContain('$9.00')
    expect(card(one.product.slug)).not.toContain('From')
    expect(card(one.product.slug)).toContain('Sold out')
  })

  test('there is one select for each option, and the first variant that can be bought is chosen', async () => {
    const { product } = await framed()
    const html = withScript(await page(product.slug))
    expect(html).toMatch(/<label>Size<select/)
    expect(html).toMatch(/<label>Frame<select/)
    expect(chosen(html).slice(0, 2)).toEqual(['A4', 'None'])
    expect(html).toContain('$18.00')
    expect(html).toContain('3 left')
    expect(html).toContain('>Add to cart</button>')
    expect(html).not.toContain('>Buy</button>')
    expect(html.match(/<option>\d+<\/option>|<option selected="">\d+<\/option>/g)).toHaveLength(3)
  })

  test('?variant= chooses in advance, a sold-out one says so, and it shows its own photo', async () => {
    const { product, sku } = await framed()
    const a3 = await page(product.slug, await sku('A3 / None'))
    expect(chosen(a3).slice(0, 2)).toEqual(['A3', 'None'])
    expect(a3).toContain('12 left')
    expect(withScript(a3).match(/<option[^>]*>\d+<\/option>/g)).toHaveLength(10)
    const oak = withScript(await page(product.slug, (await sku('A4 / Oak')).toLowerCase()))
    expect(chosen(oak)).toEqual(['A4', 'Oak'])
    expect(oak).toContain('Sold out')
    expect(oak).not.toContain('</button>')
    expect(mainPhoto(oak)).toBe('The oak frame')
    for (const alt of ['The print', 'The back of the print']) expect(oak).toContain(`alt="${alt}"`)
    expect(mainPhoto(a3)).toBe('The print')
    expect(a3).toContain('alt="The back of the print"')
  })

  test('an unknown, switched-off or doubled ?variant= falls back quietly', async () => {
    const { product, sku } = await framed()
    for (const asked of ['NOPE', await sku('A3 / Oak'), ['a', 'b'], '']) {
      expect(chosen(await page(product.slug, asked)).slice(0, 2)).toEqual(['A4', 'None'])
    }
  })

  test('without JavaScript every variant, its price and what is left can be read', async () => {
    const { product } = await framed()
    const html = await page(product.slug)
    const list = noScript(html)
    expect(list).toContain('A4 / None: $18.00, 3 left')
    expect(list).toContain('A4 / Oak: $25.00, Sold out')
    expect(list).toContain('A3 / None: $30.00, 12 left')
    expect(list).not.toContain('A3 / Oak')
    expect(list).toContain('display:none')
    expect(html).not.toContain('totalStock')
    expect(html).not.toContain('newVariantPrice')
  })

  test('a product without options has no option select, and the description of the page gives the price', async () => {
    const { product } = await makeProduct(2, { price: 6500, slug: shortSlug(), title: 'Proof' })
    const html = withScript(await page(product.slug))
    expect(html).not.toMatch(/<label>(?!Quantity)/)
    expect(html).toContain('2 left')
    expect(noScript(await page(product.slug))).toContain('$65.00, 2 left')
    const meta = await generateMetadata({ params: Promise.resolve({ slug: product.slug }), searchParams: Promise.resolve({}) })
    expect(meta).toMatchObject({ title: 'Proof', description: 'Proof, $65.00.' })
    await expect(page('no-such-print')).rejects.toThrow('NOT_FOUND')
  })

  test('the last item held by a checkout shows Sold out without the button, and is back once that checkout ends', async () => {
    const { product, variant } = await makeProduct(1, { slug: shortSlug() })
    const sale = await buy(variant.id)
    const held = withScript(await page(product.slug))
    expect(held).toContain('Sold out')
    expect(held).not.toContain('</button>')
    await backOut(sale.reference)
    expect((await variantsOf(product.id))[0]?.left).toBe(1)
    expect(withScript(await page(product.slug))).toContain('1 left')
  })
})

/** A tab's sessionStorage. */
function tabStorage() {
  const items = new Map<string, string>()
  return {
    items,
    getItem: (key: string) => items.get(key) ?? null,
    setItem: (key: string, value: string) => void items.set(key, value),
    removeItem: (key: string) => void items.delete(key),
  }
}
const refused = () => {
  throw new Error('SecurityError')
}
const json = (body: unknown, status = 200): Response => Response.json(body, { status })
/** Stands in for the store: POST /buy answers with a return code, and POST /cancel with what is given. */
function store(cancel: () => Response | Promise<Response> = () => json({ ended: true }), bought: object = { url: 'https://pay.example/1', returnCode: 'code-1' }) {
  const calls: { path: string; body: unknown }[] = []
  vi.stubGlobal('fetch', async (path: string, init: RequestInit) => {
    calls.push({ path, body: JSON.parse(String(init.body)) })
    return path === '/buy' ? json(bought) : cancel()
  })
  return { cancels: () => calls.filter((call) => call.path === '/cancel').map((call) => call.body), calls }
}

/** What Checkout sends in these tests. Its id is a real one, because what a tab remembers is checked when it is read back. */
const cart = [{ variant: randomUUID(), quantity: 1 }]

describe('coming back from Stripe', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })
  const tab = () => {
    const storage = tabStorage()
    vi.stubGlobal('sessionStorage', storage)
    return storage
  }
  const quiet = () => [vi.spyOn(console, 'warn').mockImplementation(() => {}), vi.spyOn(console, 'error').mockImplementation(() => {})]

  test('Checkout sends variants and quantities, and keeps the code before leaving', async () => {
    const storage = tab()
    const { calls } = store()
    expect(await openCartPayment([{ variant: 'variant-1', quantity: 2 }])).toEqual({ url: 'https://pay.example/1' })
    expect(calls).toEqual([{ path: '/buy', body: { lines: [{ variant: 'variant-1', quantity: 2 }] } }])
    expect(storage.items.get('return-code')).toBe('code-1')
  })

  test('the code is sent once, however often the page asks, and then forgotten', async () => {
    const storage = tab()
    const { cancels } = store()
    await openCartPayment(cart)
    expect(await Promise.all([endLeftCheckout(), endLeftCheckout()])).toEqual([true, true])
    expect(cancels()).toEqual([{ returnCode: 'code-1' }])
    expect(storage.items.size).toBe(0)
    expect(await endLeftCheckout()).toBe(false)
    expect(cancels()).toHaveLength(1)
  })

  test('an answer that nothing was ended, or that the code cannot be read, also forgets it', async () => {
    for (const answer of [json({ ended: false }), json({ error: 'bad-request' }, 400)]) {
      const storage = tab()
      store(() => answer)
      await openCartPayment(cart)
      expect(await endLeftCheckout()).toBe(true)
      expect(storage.items.size).toBe(0)
    }
  })

  test('when Stripe or the network cannot be reached the code is kept for the next visit, and nothing is logged with it', async () => {
    const logs = quiet()
    const offline = () => Promise.reject(new TypeError('offline'))
    for (const answer of [() => json({}, 502), () => json({}, 500), offline]) {
      const storage = tab()
      const { cancels } = store(answer)
      await openCartPayment(cart)
      expect(await endLeftCheckout()).toBe(false)
      expect(await endLeftCheckout()).toBe(false)
      expect(cancels()).toHaveLength(2)
      expect(storage.items.get('return-code')).toBe('code-1')
    }
    const logged = logs.flatMap((log) => log.mock.calls.flat().map(String))
    expect(logged.length).toBeGreaterThan(0)
    expect(logged.join()).not.toContain('code-1')
  })

  test('each tab ends only its own checkout', async () => {
    const first = tab()
    store(undefined, { url: 'u', returnCode: 'first' })
    await openCartPayment(cart)
    const second = tab()
    const { cancels } = store(undefined, { url: 'u', returnCode: 'second' })
    await openCartPayment(cart)
    await endLeftCheckout()
    expect(cancels()).toEqual([{ returnCode: 'second' }])
    expect(first.items.get('return-code')).toBe('first')
    expect(second.items.size).toBe(0)
  })

  test('a browser that refuses sessionStorage can still check out, and an answer without a code is nothing to remember', async () => {
    quiet()
    vi.stubGlobal('sessionStorage', { getItem: refused, setItem: refused, removeItem: refused })
    const { cancels } = store()
    expect(await openCartPayment(cart)).toEqual({ url: 'https://pay.example/1' })
    expect(await endLeftCheckout()).toBe(false)
    expect(cancels()).toEqual([])
    const storage = tab()
    store(undefined, { url: 'https://pay.example/2' })
    expect(await openCartPayment(cart)).toEqual({ url: 'https://pay.example/2' })
    expect(storage.items.size).toBe(0)
  })

  test('a refusal or no answer gives plain words and remembers nothing', async () => {
    quiet()
    const storage = tab()
    vi.stubGlobal('fetch', async () => json({ error: 'sold-out' }, 409))
    expect(await openCartPayment(cart)).toEqual({ problem: expect.stringContaining('not enough left') })
    vi.stubGlobal('fetch', async () => new Response('<html>', { status: 502 }))
    expect(await openCartPayment(cart)).toEqual({ problem: expect.stringContaining('did not answer') })
    expect(storage.items.size).toBe(0)
  })

  test('the thanks page forgets the code, also when the browser refuses storage', async () => {
    const storage = tab()
    store()
    await openCartPayment(cart)
    const script = /<script>(.*?)<\/script>/s.exec(renderToStaticMarkup(ThanksPage()))?.[1] ?? ''
    runInNewContext(script, { sessionStorage: storage, console })
    expect(storage.items.has('return-code')).toBe(false)
    const warned: unknown[] = []
    runInNewContext(script, { sessionStorage: { removeItem: refused }, console: { warn: (line: unknown) => warned.push(line) } })
    expect(warned).toHaveLength(1)
  })
})
