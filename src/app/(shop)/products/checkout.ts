// The browser's side of a checkout: opening one for the cart, and remembering in this tab which one it left for, so
// that coming back ends it, or paying takes what was bought out of the cart. The return code can end that one
// checkout, so it is never logged.
import { z } from 'zod'
import { shortLine, type Line, type Short } from '@/store/schemas'
import { parseLines, removeBought } from '../cart/storage'

const KEY = 'return-code'
const SENT = 'checkout-lines'

// What the shopper reads for each error that POST /buy can answer.
const messages = new Map<string | undefined, string>([
  ['sold-out', 'Nothing was ordered, because there are not enough left.'],
  ['checkout-failed', 'The payment page could not be opened. Please try again in a moment.'],
  ['bad-request', 'That cart could not be read. Reload the page and try again.'],
  ['server-error', 'Something went wrong in the store. Please try again in a moment.'],
])
const noAnswer = 'The store did not answer. Check your connection and try again.'

const buyAnswer = z.object({ url: z.string(), returnCode: z.string(), error: z.string(), short: z.array(shortLine) }).partial()

/**
 * A script for the thanks page: the checkout is over, so its code is dropped at once, before anything can send it.
 * What it was sent stays, for `takeOutBought`. Logs when the browser refuses storage.
 */
export const forgetScript = `try{sessionStorage.removeItem(${JSON.stringify(KEY)})}catch{console.warn('This browser does not allow storage.')}`

// A browser may refuse sessionStorage. Checkout still works: the store ends unpaid checkouts by itself later.
function inStorage<T>(use: (storage: Storage) => T): T | undefined {
  try {
    return use(sessionStorage)
  } catch (cause) {
    console.warn('This browser does not allow storage.', cause)
    return undefined
  }
}

const post = (path: string, body: object, signal?: AbortSignal): Promise<Response> =>
  fetch(path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), signal })

const forget = (): void =>
  inStorage((storage) => {
    storage.removeItem(KEY)
    storage.removeItem(SENT)
  })

/**
 * Asks the store for a payment page for the cart, and keeps the return code and the lines before the browser leaves.
 * Takes the lines. Returns the address to go to, or the sentence the shopper reads, with what ran out if that is why.
 * Never throws.
 */
export async function openCartPayment(lines: Line[]): Promise<{ url: string } | { problem: string; short?: Short[] }> {
  // The checkout this tab left may hold the very items wanted now, and its code is about to be replaced.
  await endLeftCheckout()
  try {
    const response = await post('/buy', { lines })
    const answer = buyAnswer.parse(await response.json())
    if (response.ok && answer.url) {
      const code = answer.returnCode
      if (code) {
        inStorage((storage) => {
          storage.setItem(KEY, code)
          storage.setItem(SENT, JSON.stringify(lines))
        })
      }
      return { url: answer.url }
    }
    return { problem: messages.get(answer.error) ?? noAnswer, short: answer.short }
  } catch (cause) {
    console.error('Checkout failed', cause)
    return { problem: noAnswer }
  }
}

/**
 * For the thanks page, which Stripe shows only after payment: takes what this tab's checkout was sent out of the cart,
 * and forgets that checkout. Does nothing in a tab with none, so a second visit takes nothing more. Never throws.
 */
export function takeOutBought(): void {
  const sent = parseLines(inStorage((storage) => storage.getItem(SENT)) ?? null)
  if (!sent.length) return
  removeBought(sent)
  forget()
}

async function send(): Promise<boolean> {
  const returnCode = inStorage((storage) => storage.getItem(KEY))
  if (!returnCode) return false
  try {
    // The time limit is what keeps Checkout from waiting for ever when no answer comes.
    const response = await post('/cancel', { returnCode }, AbortSignal.timeout(30_000))
    // A code the store cannot read (400) will never work, so it is dropped too.
    if (!response.ok && response.status !== 400) {
      console.warn(`The checkout left behind was not ended (${response.status}). It is tried again at the next visit.`)
      return false
    }
  } catch (cause) {
    console.warn('The checkout left behind was not ended. It is tried again at the next visit.', cause)
    return false
  }
  forget()
  return true
}

let sending: Promise<boolean> | undefined

/**
 * Ends the checkout this tab left for, if it left one. Calls made while one is on its way share it, so it is sent once.
 * Returns true when the store has dealt with the code, so the stock shown may be old. Returns false when there was nothing
 * to send, no answer, or an error from the store: the code is then kept for the next visit. Never throws.
 */
export function endLeftCheckout(): Promise<boolean> {
  sending ??= send().finally(() => {
    sending = undefined
  })
  return sending
}
