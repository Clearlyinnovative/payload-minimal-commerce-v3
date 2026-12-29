'use client'
// The part of a product page that runs in the browser: choosing a variant and adding it to the cart. It gets plain data
// and formatted prices, since of the store's code the browser loads only the checks in `schemas.ts`.
import Link from 'next/link'
import { useState, type FormEvent, type ReactNode } from 'react'
import { MAX_ITEMS } from '@/store/schemas'
import { addToCart, readCart } from './cart/storage'
import { useCart } from './cart/use-cart'
import { Photo, type Picture } from './photo'

/** A variant as the browser needs it. */
export type Choice = {
  id: string
  /** Its value of each option, in the order of the options. */
  values: string[]
  /** Formatted, for example "$18.00". */
  price: string
  left: number
  /** The most one order can take. 0 when sold out. */
  max: number
  /** Its own photo, when it has one. */
  photo: Picture | null
}

type Props = {
  title: string
  /** What the server wrote to go under the form: the description, and the list for a browser without JavaScript. */
  children: ReactNode
  options: { name: string; values: string[] }[]
  variants: Choice[]
  /** The option values to start with. They are followed until the shopper chooses. */
  initial: string[]
  /** The product's photos, the first one first. */
  photos: Picture[]
}

/** The product page's photos, price, option selects and Add to cart button. A combination that cannot be bought says why. */
export function ProductForm({ title, children, options, variants, initial, photos }: Props) {
  const [picked, setPicked] = useState<string[]>()
  const [quantity, setQuantity] = useState(1)
  // What became of the last press. A failure is announced at once, as an alert.
  const [said, setSaid] = useState<{ text: string; failed?: boolean }>()
  // Undefined until the page is ready to keep a cart, so the button waits until then.
  const cart = useCart()

  const values = picked ?? initial
  const chosen = variants.find((variant) => variant.values.every((value, i) => value === values[i]))
  const amount = Math.min(quantity, chosen?.max ?? 1)
  const main = chosen?.photo ?? photos[0] ?? null

  function add(event: FormEvent) {
    event.preventDefault()
    if (!chosen) return
    const result = addToCart(chosen.id, amount, chosen.left)
    const held = readCart().find((line) => line.variant === chosen.id)?.quantity
    if (result === 'added') setSaid({ text: `Added to your cart, which now holds ${held} of this.` })
    else if (result === 'most') setSaid({ text: `Your cart already holds ${held} of this, the most you can buy.` })
    else if (result === 'full') setSaid({ text: `Your cart is full: it holds ${MAX_ITEMS} different items.`, failed: true })
    else setSaid({ text: 'This browser does not allow the cart to be saved, so it cannot be used.', failed: true })
  }

  return (
    <article className="product">
      <div className="photos">
        <Photo photo={main} />
        {photos.filter((photo) => photo.url !== main?.url).map((photo) => (
          <Photo key={photo.url} photo={photo} lazy />
        ))}
      </div>
      <div>
        <h1>{title}</h1>
        <div className="chosen" aria-live="polite">
          {chosen ? (
            <>
              <p className="price">{chosen.price}</p>
              {chosen.left ? <p>{chosen.left} left</p> : <p className="sold-out">Sold out</p>}
            </>
          ) : (
            <p className="sold-out">This combination is not available.</p>
          )}
        </div>
        <form className="buy" onSubmit={add}>
          {options.map((option, i) => (
            <label key={option.name}>
              {option.name}
              <select
                value={values[i]}
                onChange={(event) => {
                  setPicked(values.with(i, event.target.value))
                  setSaid(undefined)
                }}
              >
                {option.values.map((value) => (
                  <option key={value}>{value}</option>
                ))}
              </select>
            </label>
          ))}
          {!!chosen?.left && (
            <>
              <label>
                Quantity
                <select
                  value={amount}
                  onChange={(event) => {
                    setQuantity(Number(event.target.value))
                    setSaid(undefined)
                  }}
                >
                  {Array.from({ length: chosen.max }, (_, i) => (
                    <option key={i + 1}>{i + 1}</option>
                  ))}
                </select>
              </label>
              <button disabled={!cart}>Add to cart</button>
            </>
          )}
          {/* Always here, so that a screen reader notices what is put in it. */}
          <p role="status">
            {said && !said.failed && (
              <>
                {said.text} <Link href="/cart">View cart</Link>
              </>
            )}
          </p>
          {said?.failed && <p role="alert">{said.text}</p>}
        </form>
        {children}
      </div>
    </article>
  )
}
