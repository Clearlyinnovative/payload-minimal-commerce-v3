// Checks for data from outside: the buy and cancel requests, the cancel link, the cart a browser keeps and the numbers an owner types.
// The browser loads this file too, so it imports nothing but Zod.
import { z } from 'zod'

/** The most of one item that one order can take. */
export const MAX_QUANTITY = 10
/** The most different items in one cart, and so in one order. Stripe's checkout page takes at most 100. */
export const MAX_ITEMS = 20

/**
 * One line of a cart: a variant id and a quantity from 1 to MAX_QUANTITY. Zod drops everything else, so a price sent
 * along is never read. The id comes out in lowercase, so that one variant written two ways cannot pass as two, which
 * would count its stock once for each and sell more than there is.
 */
export const cartLine = z.object({
  variant: z.uuid().toLowerCase(),
  quantity: z.int().min(1).max(MAX_QUANTITY),
})

/** One variant and how many of it. */
export type Line = z.infer<typeof cartLine>

const eachVariantOnce = (lines: Line[]): boolean => new Set(lines.map((line) => line.variant)).size === lines.length

/**
 * What the browser may send to buy: a cart of 1 to MAX_ITEMS lines with no variant twice, or one line by itself.
 * Both come out as `lines`. `fromCart` says which it was, and only decides where Stripe's back arrow leads.
 * The single line is tried first, so it wins when a body holds both.
 */
export const buyRequest = z.union([
  cartLine.transform((line) => ({ lines: [line], fromCart: false })),
  z.object({ lines: z.array(cartLine).min(1).max(MAX_ITEMS).refine(eachVariantOnce) }).transform(({ lines }) => ({ lines, fromCart: true })),
])

/** What a shopper is told ran out: the variant, and how many of it can still be bought. */
export const shortLine = z.object({ variant: z.string(), left: z.int().min(0) })

/** One thing that ran out. */
export type Short = z.infer<typeof shortLine>

/** The private code in the "back to the store" link: 32 random bytes written as hex. */
export const returnCodeShape = z.string().regex(/^[0-9a-f]{64}$/)

/** What the browser may send to leave a checkout: its return code. Zod drops everything else. */
export const cancelRequest = z.object({ returnCode: returnCodeShape })

/**
 * A field check for amounts and counts. A custom `validate` replaces Payload's own, so this checks "required" and the minimum itself.
 * It also refuses numbers too large to be kept exactly.
 * Takes the smallest allowed number. The check returns true, or the sentence the owner reads.
 */
export const wholeNumber = (min: number) => (value: unknown): true | string => (typeof value === 'number' && Number.isSafeInteger(value) && value >= min) || `Enter a whole number, ${min} or more.`
