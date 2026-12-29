// What the final review found: ways to pay that the store never asked for, a store that cannot start, and a SITE_URL with a path.
import { expect, test, vi } from 'vitest'
import { POST as buyRoute } from '@/app/(shop)/buy/route'
import { POST as webhookRoute } from '@/app/(shop)/stripe-webhook/route'
import { parseEnv } from '@/env'
import { testEnv } from './env'
import { fakeStripe, signedMessage } from './fake-stripe'
import { buy, makeProduct } from './helpers'

const app = vi.hoisted(() => ({ broken: false }))
// Stands for a database that is away when Payload starts.
vi.mock('payload', async (original) => {
  const real = await original<typeof import('payload')>()
  const getPayload: typeof real.getPayload = async (options) => {
    if (app.broken) throw new Error('cannot connect for buyer@example.com')
    return real.getPayload(options)
  }
  return { ...real, getPayload }
})

test("Stripe's page offers cards only, without the bank payments and Klarna that Link would add", async () => {
  const { variant } = await makeProduct(1)
  const { reference } = await buy(variant.id)
  const params = fakeStripe.sessions.get(reference)?.params
  expect(params?.['allowed_payment_method_types[0]']).toBe('card')
  expect(params?.['wallet_options[link][display]']).toBe('never')
})

test('a store that cannot start still gives /buy and Stripe a proper answer, and logs no address', async () => {
  const lines: string[] = []
  const spy = vi.spyOn(console, 'error').mockImplementation((...parts: unknown[]) => { lines.push(parts.map(String).join(' ')) })
  app.broken = true
  try {
    const response = await buyRoute(new Request('http://localhost:3000/buy', { method: 'POST', body: '{}' }))
    expect(response.status).toBe(500)
    expect(response.headers.get('cache-control')).toBe('no-store')
    expect(await response.json()).toEqual({ error: 'server-error' })
    // 500 is what makes Stripe send the message again.
    expect((await webhookRoute(signedMessage('checkout.session.completed', 'cs_test_any'))).status).toBe(500)
  } finally {
    app.broken = false
    spy.mockRestore()
  }
  expect(lines).toHaveLength(2)
  expect(lines.join('\n')).not.toContain('buyer@example.com')
})

test('SITE_URL is the address of a site and nothing more', () => {
  const read = (SITE_URL: string) => () => parseEnv({ ...testEnv, SITE_URL })
  for (const good of ['http://localhost:3000', 'https://shop.example.com', 'https://shop.example.com:8443']) expect(read(good)().SITE_URL).toBe(good)
  for (const bad of ['https://example.com/', 'https://example.com/shop', 'https://example.com?a=1', 'https://example.com#a', 'ftp://example.com']) expect(read(bad), bad).toThrow('SITE_URL')
})
