// What the browser keeps for the cart, what the cart page shows from it, and when it is emptied.
import { randomUUID } from 'node:crypto'
import { createRequire } from 'node:module'
import type { ReactNode } from 'react'
import { afterEach, describe, expect, test, vi } from 'vitest'
import { cartRows } from '@/app/(shop)/cart/cart-view'
import CartPage from '@/app/(shop)/cart/page'
import { addToCart, readCart, removeFromCart, setQuantity } from '@/app/(shop)/cart/storage'
import { endLeftCheckout, openCartPayment, takeOutBought } from '@/app/(shop)/products/checkout'
import { MAX_ITEMS } from '@/store/schemas'

vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: () => {} }), usePathname: () => '/cart' }))
// react-dom ships no types, and the project does not add a package for them.
const { renderToStaticMarkup }: { renderToStaticMarkup: (node: ReactNode) => string } = createRequire(import.meta.url)('react-dom/server')

const [A, B, C] = [randomUUID(), randomUUID(), randomUUID()]
const two = [{ variant: A, quantity: 2 }, { variant: B, quantity: 1 }]

function memory() {
  const items = new Map<string, string>()
  return {
    items,
    getItem: (key: string) => items.get(key) ?? null,
    setItem: (key: string, value: string) => void items.set(key, value),
    removeItem: (key: string) => void items.delete(key),
  }
}
const browser = () => {
  const [kept, tab] = [memory(), memory()]
  vi.stubGlobal('localStorage', kept)
  vi.stubGlobal('sessionStorage', tab)
  return { kept, tab }
}
const refused = () => {
  throw new Error('SecurityError')
}
/** Stands in for the store, and notes what was sent. */
const answers = (buy: object, status = 200) => {
  const sent: { path: string; body: unknown }[] = []
  vi.stubGlobal('fetch', async (path: string, init: RequestInit) => {
    sent.push({ path, body: JSON.parse(String(init.body)) })
    return path === '/buy' ? Response.json(buy, { status }) : Response.json({ ended: true })
  })
  return sent
}
const stored = (kept: ReturnType<typeof memory>): unknown => JSON.parse(kept.items.get('cart') ?? 'null')

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('the cart in the browser', () => {
  test('keeps variants and quantities and nothing else', () => {
    const { kept } = browser()
    expect(addToCart(A, 2, 10)).toBe('added')
    expect(addToCart(B, 1, 3)).toBe('added')
    expect(addToCart(A, 1, 10)).toBe('added')
    expect(stored(kept)).toEqual([{ variant: A, quantity: 3 }, { variant: B, quantity: 1 }])
    setQuantity(A, 5)
    removeFromCart(B)
    expect(readCart()).toEqual([{ variant: A, quantity: 5 }])
  })

  test(`stops at the most there is of one item, and at ${MAX_ITEMS} different items`, () => {
    browser()
    addToCart(A, 2, 3)
    expect(addToCart(A, 2, 3)).toBe('added')
    expect(readCart()).toEqual([{ variant: A, quantity: 3 }])
    expect(addToCart(A, 1, 3)).toBe('most')
    for (let i = 1; i < MAX_ITEMS; i++) addToCart(randomUUID(), 1, 10)
    expect(addToCart(B, 1, 10)).toBe('full')
    expect(readCart()).toHaveLength(MAX_ITEMS)
  })

  test('reads a damaged or meddled-with cart as what is sound in it', () => {
    const { kept } = browser()
    for (const bad of ['', 'nonsense', '{}', 'null', '7']) {
      kept.setItem('cart', bad)
      expect(readCart()).toEqual([])
    }
    kept.setItem('cart', JSON.stringify([{ variant: A, quantity: 1, price: 1 }, { variant: A.toUpperCase(), quantity: 2 }, { variant: B, quantity: 0 }, { variant: 'x', quantity: 1 }, { variant: C, quantity: 11 }, null]))
    expect(readCart()).toEqual([{ variant: A, quantity: 1 }])
    kept.setItem('cart', JSON.stringify(Array.from({ length: MAX_ITEMS + 5 }, () => ({ variant: randomUUID(), quantity: 1 }))))
    expect(readCart()).toHaveLength(MAX_ITEMS)
  })

  test('says so when the browser refuses storage', () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    vi.stubGlobal('localStorage', { getItem: refused, setItem: refused, removeItem: refused })
    expect(addToCart(A, 1, 1)).toBe('no-storage')
    expect(readCart()).toEqual([])
  })

  test('shows prices and a total from the store, and marks what is gone or short', () => {
    const known = [{ id: A, label: 'Blue Print, A3', price: 2600, left: 5 }, { id: B, label: 'Red Sun', price: 6500, left: 1 }]
    const shown = cartRows([{ variant: A, quantity: 2 }, { variant: B, quantity: 3 }, { variant: C, quantity: 1 }], known)
    expect(shown.total).toBe(2 * 2600 + 3 * 6500)
    expect(shown.rows).toMatchObject([{ variant: A, item: known[0], short: false }, { variant: B, item: known[1], short: true }, { variant: C, item: undefined }])
  })
})

describe('checkout and after', () => {
  test('sends the lines only, and remembers in this tab what was sent', async () => {
    const { kept, tab } = browser()
    const sent = answers({ url: 'https://pay.example/1', returnCode: 'code-1' })
    kept.setItem('cart', JSON.stringify(two))
    expect(await openCartPayment(two)).toEqual({ url: 'https://pay.example/1' })
    expect(sent).toEqual([{ path: '/buy', body: { lines: two } }])
    expect(tab.items.get('return-code')).toBe('code-1')
    // Not emptied yet: nobody has paid.
    expect(stored(kept)).toEqual(two)
  })

  test('ends the checkout left behind before it asks for another, so its items are free and the new code is kept', async () => {
    const { tab } = browser()
    tab.setItem('return-code', 'old')
    const sent: string[] = []
    let answer: (response: Response) => void = () => {}
    vi.stubGlobal('fetch', (path: string) => {
      sent.push(path)
      return path === '/cancel' ? new Promise<Response>((done) => (answer = done)) : Promise.resolve(Response.json({ url: 'u', returnCode: 'new' }))
    })
    const onItsWay = endLeftCheckout()
    const paying = openCartPayment(two)
    await new Promise((done) => setTimeout(done, 20))
    expect(sent).toEqual(['/cancel'])
    answer(Response.json({ ended: true }))
    await Promise.all([onItsWay, paying])
    expect(sent).toEqual(['/cancel', '/buy'])
    expect(tab.items.get('return-code')).toBe('new')
  })

  test('after paying, what was bought leaves the cart and what was added since stays', async () => {
    const { kept, tab } = browser()
    answers({ url: 'u', returnCode: 'code-1' })
    await openCartPayment(two)
    kept.setItem('cart', JSON.stringify([{ variant: A, quantity: 3 }, { variant: B, quantity: 1 }, { variant: C, quantity: 1 }]))
    takeOutBought()
    expect(stored(kept)).toEqual([{ variant: A, quantity: 1 }, { variant: C, quantity: 1 }])
    expect(tab.items.size).toBe(0)
    // Opening the thanks page again takes nothing more.
    takeOutBought()
    expect(stored(kept)).toHaveLength(2)
  })

  test('a tab that never checked out takes nothing from the cart', () => {
    const { kept } = browser()
    kept.setItem('cart', JSON.stringify(two))
    takeOutBought()
    expect(stored(kept)).toEqual(two)
  })

  test('coming back without paying keeps the cart and forgets the checkout', async () => {
    const { kept, tab } = browser()
    answers({ url: 'u', returnCode: 'code-1' })
    kept.setItem('cart', JSON.stringify(two))
    await openCartPayment(two)
    expect(await endLeftCheckout()).toBe(true)
    expect(tab.items.size).toBe(0)
    expect(stored(kept)).toEqual(two)
  })

  test('a refusal hands on what ran out, and an answer of the wrong shape is no answer', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    browser()
    answers({ error: 'sold-out', short: [{ variant: B, left: 0 }] }, 409)
    expect(await openCartPayment(two)).toEqual({ problem: expect.stringContaining('Nothing was ordered'), short: [{ variant: B, left: 0 }] })
    answers({ error: 'sold-out', short: 'all of it' }, 409)
    expect(await openCartPayment(two)).toEqual({ problem: expect.stringContaining('did not answer') })
  })
})

test('the cart page says what it needs without JavaScript, and reads nothing from storage on the server', async () => {
  const html = renderToStaticMarkup(await CartPage())
  expect(html).toMatch(/<noscript>.*JavaScript.*<\/noscript>/s)
  expect(html).toContain('Your cart</h1>')
  expect(html).not.toContain('Checkout')
})
