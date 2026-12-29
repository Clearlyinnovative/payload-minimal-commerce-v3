// Presses Checkout on a cart, and makes what the cart's tests share.
import { randomUUID } from 'node:crypto'
import { POST as buyRoute } from '@/app/(shop)/buy/route'
import { makeProduct, payload } from './helpers'

export type Line = { variant: string; quantity: number }
export type Answer = { status: number; error?: string; short?: { variant: string; left: number }[]; reference: string; returnCode: string }

/** Sends a body to POST /buy as it is. */
export async function send(body: unknown): Promise<Answer> {
  const response = await buyRoute(new Request('http://localhost:3000/buy', { method: 'POST', body: JSON.stringify(body) }))
  const { url, error, short, returnCode = '' } = (await response.json()) as Partial<Answer> & { url?: string }
  return { status: response.status, error, short, returnCode, reference: url?.split('/').at(-1) ?? '' }
}
export const buyCart = (lines: Line[]): Promise<Answer> => send({ lines })
/** One of each, in the order given. */
export const oneOfEach = (...ids: string[]): Line[] => ids.map((variant) => ({ variant, quantity: 1 }))

/** Products with these stocks, one variant each, at $10, $11 and so on. Returns the variant ids, oldest first, which is also id order. */
export async function stocked(...stocks: number[]): Promise<string[]> {
  const ids: string[] = []
  for (const [i, stock] of stocks.entries()) ids.push((await makeProduct(stock, { title: `Print ${i}`, slug: randomUUID(), price: 1000 + i * 100 })).variant.id)
  return ids
}
export const productOf = async (variant: string): Promise<string> => (await payload.findByID({ collection: 'variants', id: variant, depth: 0 })).product as string
