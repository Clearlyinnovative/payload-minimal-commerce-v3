// Turns the price an owner types into the whole number that is stored, and back. Never rounds or guesses.
// The browser and the server both load this file, so it imports nothing.

/** A typed price: the amount in the currency's smallest unit (cents), or the sentence the owner reads. */
type PriceReading = { amount: number; problem?: never } | { problem: string; amount?: never }

// The currencies Stripe counts in whole units (https://docs.stripe.com/currencies). It counts all others the store accepts in
// hundredths. Don't ask Intl instead: it says "no decimals" for many of those, such as cop, and shoppers would pay 1/100 of the price.
const wholeUnits = new Set(['bif', 'clp', 'djf', 'gnf', 'jpy', 'kmf', 'krw', 'mga', 'pyg', 'rwf', 'vnd', 'vuv', 'xaf', 'xof', 'xpf'])

/** How many decimals Stripe gives a currency, from its lowercase code: 2 for usd, 0 for jpy. */
export const currencyDecimals = (currency: string): number => (wholeUnits.has(currency) ? 0 : 2)

/**
 * A stored amount as the owner types it, for example 1805 as "18.05". Takes the stored value and the currency's decimals.
 * Returns an empty text for anything that is not a whole number.
 */
export function priceText(amount: unknown, decimals: number): string {
  return typeof amount === 'number' && Number.isInteger(amount) ? (amount / 10 ** decimals).toFixed(decimals) : ''
}

/** A stored amount as money, for example 1805 as "$18.05". Takes the amount and the currency's lowercase code. */
export function moneyText(amount: number, currency: string): string {
  const digits = currencyDecimals(currency)
  return new Intl.NumberFormat('en-US', { style: 'currency', currency, minimumFractionDigits: digits, maximumFractionDigits: digits }).format(Number(priceText(amount, digits)))
}

/**
 * Reads a typed price. Takes the text, the currency's decimals and the lowest amount allowed, in the smallest unit.
 * Returns the amount, or why the text is refused.
 */
export function readPrice(text: string, decimals: number, min: number): PriceReading {
  const example = priceText(18 * 10 ** decimals, decimals)
  const typed = text.trim()
  if (!typed) return { problem: `Type a price such as ${example}.` }
  const parts = /^(\d+)(?:\.(\d+))?$/.exec(typed)
  if (!parts) {
    const form = decimals ? 'with a dot for decimals and no currency sign' : 'in whole numbers and with no currency sign'
    return { problem: `Type a price such as ${example}, ${form}.` }
  }
  const [, whole = '', fraction = ''] = parts
  if (fraction.length > decimals) {
    return { problem: decimals ? `Use at most ${decimals} decimals, such as ${example}.` : `This currency has no decimals. Type a whole number, such as ${example}.` }
  }
  // Joined as text, because multiplying 4.35 by 100 does not give a whole number.
  const amount = Number(whole + fraction.padEnd(decimals, '0'))
  if (!Number.isSafeInteger(amount)) return { problem: 'This price is too large.' }
  if (amount < min) return { problem: `The lowest price is ${priceText(min, decimals)}.` }
  return { amount }
}
