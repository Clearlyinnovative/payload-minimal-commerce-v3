// The shopper's cart, kept in this browser's localStorage: variant ids and quantities, never names or prices, so the
// pages and the store always say what things cost now. Anyone can edit what is stored, so it is checked on every read.
// This file has no React in it, because the thanks page, which the server draws, loads it through checkout.ts.
import { z } from 'zod'
import { cartLine, MAX_ITEMS, MAX_QUANTITY, type Line } from '@/store/schemas'

const KEY = 'cart'
/** The event this tab gets when it changes the cart. The browser tells only other tabs about a change to localStorage. */
export const CHANGED = 'cart-changed'
const anyList = z.array(z.unknown())

/**
 * The sound lines in a stored text: each checked, no variant twice, at most MAX_ITEMS. Takes the text, or null when
 * nothing is stored. Whatever is unsound is left out, so a damaged cart never breaks a page. Never throws.
 */
export function parseLines(text: string | null): Line[] {
  let value: unknown
  try {
    value = JSON.parse(text ?? '[]')
  } catch {
    return []
  }
  const lines = new Map<string, Line>()
  for (const item of anyList.safeParse(value).data ?? []) {
    const line = cartLine.safeParse(item).data
    if (line && !lines.has(line.variant)) lines.set(line.variant, line)
  }
  return [...lines.values()].slice(0, MAX_ITEMS)
}

/** The stored text, or null when there is none or the browser refuses storage, in which case there is no cart. Never throws. */
export function stored(): string | null {
  try {
    return localStorage.getItem(KEY)
  } catch (cause) {
    console.warn('This browser does not allow storage.', cause)
    return null
  }
}

/** The lines in the cart, oldest first. Empty when the browser refuses storage. Never throws. */
export const readCart = (): Line[] => parseLines(stored())

/** Stores the cart and tells the page. Returns false when the browser refuses. */
function write(lines: Line[]): boolean {
  try {
    localStorage.setItem(KEY, JSON.stringify(lines))
  } catch (cause) {
    console.warn('This browser does not allow storage.', cause)
    return false
  }
  globalThis.dispatchEvent?.(new Event(CHANGED))
  return true
}

/**
 * Adds to the cart, up to what one order can take of this variant. Takes its id, the quantity and how many are left.
 * Returns 'added'; 'most' when the cart already holds all it can of this; 'full' when it holds MAX_ITEMS different
 * items; or 'no-storage' when the browser refuses. Only 'added' changes the cart. Never throws.
 */
export function addToCart(variant: string, quantity: number, left: number): 'added' | 'most' | 'full' | 'no-storage' {
  const lines = readCart()
  const most = Math.min(MAX_QUANTITY, left)
  const line = lines.find((each) => each.variant === variant)
  if (line && line.quantity >= most) return 'most'
  if (!line && lines.length >= MAX_ITEMS) return 'full'
  if (line) line.quantity = Math.min(most, line.quantity + quantity)
  else lines.push({ variant, quantity: Math.min(most, quantity) })
  return write(lines) ? 'added' : 'no-storage'
}

/** Changes how many of a variant the cart holds. Takes its id and the new quantity. Does nothing if the browser refuses storage. */
export function setQuantity(variant: string, quantity: number): void {
  write(readCart().map((line) => (line.variant === variant ? { variant, quantity } : line)))
}

/** Takes a variant out of the cart. Takes its id. Does nothing if the browser refuses storage. */
export function removeFromCart(variant: string): void {
  write(readCart().filter((line) => line.variant !== variant))
}

/** Takes these quantities out of the cart, and leaves whatever it holds beyond them. Takes the lines that were bought. */
export function removeBought(bought: Line[]): void {
  const left = readCart().map(({ variant, quantity }) => ({ variant, quantity: quantity - (bought.find((line) => line.variant === variant)?.quantity ?? 0) }))
  write(left.filter((line) => line.quantity > 0))
}
