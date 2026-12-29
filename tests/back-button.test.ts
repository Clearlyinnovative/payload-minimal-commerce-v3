// The shopper who leaves Stripe with the browser's Back button, and /cancel when the app is in trouble.
import { expect, test, vi } from 'vitest'
import { POST as buyRoute } from '@/app/(shop)/buy/route'
import { GET as cancelRoute, POST as leaveRoute } from '@/app/(shop)/cancel/route'
import { fakeStripe, pay } from './fake-stripe'
import { backOut, buy, deliver, leftOf, makeProduct, ordersOf, PAID, payload, together } from './helpers'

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

const site = 'http://localhost:3000'
const press = async (variant: string): Promise<{ response: Response; url: string; returnCode: string; reference: string }> => {
  const response = await buyRoute(new Request(`${site}/buy`, { method: 'POST', body: JSON.stringify({ variant, quantity: 1 }) }))
  const { url, returnCode } = (await response.clone().json()) as { url: string; returnCode: string }
  return { response, url, returnCode, reference: url.split('/').at(-1) ?? '' }
}
const post = (body: string): Promise<Response> => leaveRoute(new Request(`${site}/cancel`, { method: 'POST', body }))
const leave = async (returnCode: unknown): Promise<[number, unknown]> => {
  const response = await post(JSON.stringify({ returnCode }))
  return [response.status, await response.json()]
}
const statusOf = async (variant: string): Promise<string[]> => (await ordersOf(variant)).map((order) => order.status)

test('/buy answers with the address and the return code, and nothing may store the answer', async () => {
  const { variant: { id } } = await makeProduct(1)
  const { response, returnCode, reference, url } = await press(id)
  expect(response.status).toBe(200)
  expect(response.headers.get('cache-control')).toBe('no-store')
  expect(await response.json()).toEqual({ url, returnCode })
  expect(new URL(fakeStripe.sessions.get(reference)?.params['cancel_url'] ?? '').searchParams.get('code')).toBe(returnCode)
})

test('after the Back button the last item is for sale again at once', async () => {
  const { variant: { id } } = await makeProduct(1)
  const { returnCode, reference } = await press(id)
  expect((await buy(id)).status).toBe(409)
  expect(await leave(returnCode)).toEqual([200, { ended: true }])
  expect(fakeStripe.sessions.get(reference)?.status).toBe('expired')
  expect(await statusOf(id)).toEqual(['expired'])
  expect((await buy(id)).status).toBe(200)
})

test('a used code and an unknown code get the same answer', async () => {
  const { variant: { id } } = await makeProduct(1)
  const { returnCode } = await press(id)
  await leave(returnCode)
  expect(await leave(returnCode)).toEqual([200, { ended: false }])
  expect(await leave('a'.repeat(64))).toEqual([200, { ended: false }])
})

test('a late call leaves a paid order alone, before and after the payment message', async () => {
  const { variant: { id } } = await makeProduct(1)
  const { returnCode, reference } = await press(id)
  pay(reference)
  expect(await leave(returnCode)).toEqual([200, { ended: false }])
  expect(await statusOf(id)).toEqual(['pending'])
  await deliver(PAID, reference)
  expect(await leave(returnCode)).toEqual([200, { ended: false }])
  expect(await statusOf(id)).toEqual(['paid'])
  expect(await leftOf(id)).toBe(0)
})

test("one tab's code does not end another tab's checkout", async () => {
  const { variant: { id } } = await makeProduct(2)
  const first = await press(id)
  const second = await press(id)
  await leave(first.returnCode)
  expect(await statusOf(id)).toEqual(['expired', 'pending'])
  expect(fakeStripe.sessions.get(second.reference)?.status).toBe('open')
})

test('calls at the same moment end the checkout once', async () => {
  const { variant: { id } } = await makeProduct(1)
  const { returnCode } = await press(id)
  const answers = await together(2, () => leave(returnCode))
  expect(answers.map(([status]) => status)).toEqual([200, 200])
  expect(answers.map(([, body]) => JSON.stringify(body)).sort()).toEqual(['{"ended":false}', '{"ended":true}'])
  expect(await leftOf(id)).toBe(1)
})

test('when Stripe cannot say, nothing is released and the browser is told to try again', async () => {
  const { variant: { id } } = await makeProduct(1)
  const { returnCode } = await press(id)
  fakeStripe.down = true
  try { expect((await leave(returnCode))[0]).toBe(502) } finally { fakeStripe.down = false }
  expect(await statusOf(id)).toEqual(['pending'])
  expect(await leftOf(id)).toBe(0)
  expect(await leave(returnCode)).toEqual([200, { ended: true }])
})

test('a body that is not a return code is refused', async () => {
  for (const body of ['', 'nonsense', '{}', '{"returnCode":1}', '{"returnCode":"x"}', 'null']) {
    const response = await post(body)
    expect([body, response.status]).toEqual([body, 400])
    expect(response.headers.get('cache-control')).toBe('no-store')
  }
})

test('the return code never reaches a log', async () => {
  const lines: string[] = []
  const keep = (...parts: unknown[]): void => { lines.push(parts.map(String).join(' ') + JSON.stringify(parts)) }
  const spies = [
    ...(['info', 'warn', 'error', 'debug'] as const).map((level) => vi.spyOn(payload.logger, level).mockImplementation(keep)),
    ...(['log', 'info', 'warn', 'error'] as const).map((level) => vi.spyOn(console, level).mockImplementation(keep)),
  ]
  try {
    const { variant: { id } } = await makeProduct(2)
    const first = await press(id)
    const second = await press(id)
    fakeStripe.down = true
    try {
      await leave(first.returnCode)
      await backOut(first.reference)
    } finally { fakeStripe.down = false }
    await leave(first.returnCode)
    await leave(first.returnCode)
    pay(second.reference)
    await leave(second.returnCode)
    await backOut(second.reference)
    expect(lines.length).toBeGreaterThan(0)
    for (const code of [first.returnCode, second.returnCode]) expect(lines.join('\n')).not.toContain(code)
  } finally { spies.forEach((spy) => spy.mockRestore()) }
})

test('/cancel still answers when Payload cannot start', async () => {
  const lines: string[] = []
  const spy = vi.spyOn(console, 'error').mockImplementation((...parts: unknown[]) => { lines.push(parts.map(String).join(' ')) })
  app.broken = true
  try {
    const response = await cancelRoute(new Request(`${site}/cancel?code=${'b'.repeat(64)}`))
    expect(response.status).toBe(303)
    expect(response.headers.get('location')).toBe(site)
    expect((await leave('b'.repeat(64)))[0]).toBe(502)
  } finally {
    app.broken = false
    spy.mockRestore()
  }
  expect(lines).toHaveLength(2)
  expect(lines.join('\n')).not.toMatch(/buyer@example\.com|bbbbbbbb/)
})
