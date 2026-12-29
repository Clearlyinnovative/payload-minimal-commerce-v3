'use client'
// The cart itself. The browser knows which variants are in it, and the server says what each is called, costs and has
// left. The total here is only for show: the store works out the charge again at Checkout.
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { moneyText } from '@/admin/price-input'
import { MAX_QUANTITY, type Line, type Short } from '@/store/schemas'
import { openCartPayment } from '../products/checkout'
import { removeFromCart, setQuantity } from './storage'
import { useCart } from './use-cart'

/** A variant as the cart shows it. */
type Item = {
  id: string
  /** The product's title, with the variant's name when it has one. */
  label: string
  /** In the currency's smallest unit. */
  price: number
  left: number
}

/**
 * Pairs each line of the cart with what the shop sells now. Takes the lines and the shop's items. A row without `item`
 * is no longer for sale, and `short` says that fewer are left than the cart asks for. The total leaves out what is gone.
 */
export function cartRows(lines: Line[], items: Item[]) {
  const rows = lines.map((line) => {
    const item = items.find((each) => each.id === line.variant)
    return { ...line, item, short: !!item && line.quantity > item.left }
  })
  return { rows, total: rows.reduce((sum, row) => sum + (row.item?.price ?? 0) * row.quantity, 0) }
}

/**
 * The cart page's heading, rows, total and Checkout button. Takes every item the shop sells, the store's currency, and
 * what the server wrote to go under the heading.
 */
export function CartView({ items, currency, children }: { items: Item[]; currency: string; children: ReactNode }) {
  const router = useRouter()
  const lines = useCart()
  const [paying, setPaying] = useState(false)
  const [problem, setProblem] = useState('')
  const [change, setChange] = useState('')
  const heading = useRef<HTMLHeadingElement>(null)
  const list = useRef<HTMLUListElement>(null)
  const button = useRef<HTMLButtonElement>(null)
  const removed = useRef<number>(undefined)
  const { rows, total } = cartRows(lines ?? [], items)

  // The Back button can restore this page exactly as it was left, with the button still disabled.
  useEffect(() => {
    const restored = (event: PageTransitionEvent) => {
      if (!event.persisted) return
      setPaying(false)
      setProblem('')
    }
    window.addEventListener('pageshow', restored)
    return () => window.removeEventListener('pageshow', restored)
  }, [])

  // A disabled button can lose the keyboard focus, so give it back for the next try.
  useEffect(() => {
    if (problem) button.current?.focus()
  }, [problem])

  // A removed row takes the focus with it. It goes to the row that moved up, or else the one above, or the heading.
  useEffect(() => {
    if (removed.current === undefined) return
    const buttons = list.current?.querySelectorAll('button')
    const next = buttons?.[Math.min(removed.current, buttons.length - 1)] ?? heading.current
    removed.current = undefined
    next?.focus()
  }, [rows.length])

  const ranOut = ({ variant, left }: Short): string => {
    const label = items.find((item) => item.id === variant)?.label
    if (!label) return 'An item is no longer for sale.'
    return left ? `${label}: only ${left} left.` : `${label}: none left.`
  }

  async function pay() {
    setPaying(true)
    setProblem('')
    setChange('')
    const answer = await openCartPayment(lines ?? [])
    // Stay disabled while the browser leaves the page.
    if ('url' in answer) return window.location.assign(answer.url)
    setProblem([answer.problem, ...(answer.short ?? []).map(ranOut)].join(' '))
    setPaying(false)
    // What is left has changed since the page was made.
    if (answer.short) router.refresh()
  }

  return (
    <>
      <h1 ref={heading} tabIndex={-1}>
        Your cart
      </h1>
      {children}
      {/* Always here, so that a screen reader notices what is put in it. */}
      <p role="status">{change}</p>
      {lines && !rows.length && (
        <p>
          Your cart is empty. <Link href="/">See all prints</Link>
        </p>
      )}
      {!!rows.length && (
        <div className="cart">
          <ul ref={list}>
            {rows.map(({ variant, quantity, item, short }, i) => (
              <li key={variant}>
                <h2>{item?.label ?? 'No longer for sale'}</h2>
                {item && <p className="price">{moneyText(item.price, currency)} each</p>}
                {!!item?.left && (
                  <label>
                    Quantity
                    <select
                      aria-label={`Quantity of ${item.label}`}
                      value={quantity}
                      onChange={(event) => {
                        setQuantity(variant, Number(event.target.value))
                        setProblem('')
                        setChange(`${item.label}: quantity ${event.target.value}.`)
                      }}
                    >
                      {/* A quantity above what is left stays listed: the shopper changes it, not the page. */}
                      {Array.from({ length: Math.max(quantity, Math.min(MAX_QUANTITY, item.left)) }, (_, n) => (
                        <option key={n + 1}>{n + 1}</option>
                      ))}
                    </select>
                  </label>
                )}
                {item && short && <p className="sold-out">{item.left ? `Only ${item.left} left` : 'Sold out'}</p>}
                {item && <p>{moneyText(item.price * quantity, currency)}</p>}
                <button
                  type="button"
                  aria-label={item ? `Remove ${item.label}` : 'Remove the item that is no longer for sale'}
                  onClick={() => {
                    removed.current = i
                    removeFromCart(variant)
                    setProblem('')
                    setChange(`Removed ${item?.label ?? 'an item'}.`)
                  }}
                >
                  Remove
                </button>
              </li>
            ))}
          </ul>
          <p className="total">Total: {moneyText(total, currency)}</p>
          <button ref={button} className="primary" type="button" disabled={paying} onClick={pay}>
            {paying ? 'One moment…' : 'Checkout'}
          </button>
          {problem && <p role="alert">{problem}</p>}
        </div>
      )}
    </>
  )
}
