// All Stripe code is here. What comes from Stripe passes Zod, or Stripe's signature check, before it is used.
import Stripe from 'stripe'
import { z } from 'zod'
import { env } from '../env'
import type { Order } from '../payload-types'
import { itemName } from './variants'

const stripe = new Stripe(env.STRIPE_SECRET_KEY, { timeout: 10_000, maxNetworkRetries: 1 })

// Stripe refuses a page that ends in under 30 minutes. The extra minute covers clocks that differ.
const STRIPE_MINIMUM_MINUTES = 31

type Country = Stripe.Checkout.SessionCreateParams.ShippingAddressCollection.AllowedCountry

// The Stripe fields the store reads. Everything else in an answer or a message is ignored.
const openedSession = z.object({ id: z.string().min(1), url: z.url() })
const text = z.string().nullish()
const endedSession = z.object({ id: z.string().min(1) })
const completedSession = endedSession.extend({
  payment_status: z.string(),
  customer_details: z.object({ email: text }).nullish(),
  collected_information: z
    .object({
      shipping_details: z.object({ name: text, address: z.object({ line1: text, line2: text, city: text, state: text, postal_code: text, country: text }).nullish() }).nullish(),
    })
    .nullish(),
})
const retrievedSession = z.object({ status: z.enum(['open', 'complete', 'expired']) })

/**
 * What Stripe says happened to one checkout. `reference` is its session id. 'unpaid' means the shopper finished
 * the page but the money has not arrived. Details of a payment are personal data: never log them.
 */
export type News =
  | { kind: 'paid'; reference: string; email: string | null | undefined; shipping: Order['shipping'] }
  | { kind: 'expired' | 'unpaid'; reference: string }

/**
 * Opens a Stripe payment page that lasts CHECKOUT_MINUTES, or Stripe's minimum if that is longer. Takes the pending order and
 * its return code, which a read order leaves out. `fromCart` makes the page's back arrow lead to the cart instead of the product.
 * Cards only: a method that pays later needs `checkout.session.async_payment_succeeded` in `readMessage`, or its payment waits
 * for the next `orders:check`.
 * Returns the session id and the page's address. Throws if Stripe refuses, cannot be reached or gives no address.
 */
export async function openCheckout(order: Order, returnCode: string, fromCart = false): Promise<{ reference: string; url: string }> {
  const session = await stripe.checkout.sessions.create({
    mode: 'payment', allowed_payment_method_types: ['card'],
    // Without this, Stripe's Link adds bank payments and Klarna to a page that allows only cards.
    wallet_options: { link: { display: 'never' } },
    client_reference_id: order.orderNumber,
    line_items: order.lines.map((line) => ({
      quantity: line.quantity,
      price_data: { currency: env.CURRENCY, unit_amount: line.unitPrice, product_data: { name: itemName(line.title, line.variantName) } },
    })),
    // For the owner, who looks a payment up by order number, and the buyer: Stripe may show the description on the receipt.
    payment_intent_data: {
      // Cut by whole characters: `slice` on the text can halve an emoji, and then nothing can be sent to Stripe.
      description: Array.from(`Order ${order.orderNumber}: ${order.lines.map((line) => `${line.quantity} x ${itemName(line.title, line.variantName)}`).join('; ')}`).slice(0, 500).join(''),
      metadata: { order_number: order.orderNumber },
    },
    shipping_address_collection: { allowed_countries: env.SHIPPING_COUNTRIES as Country[] },
    expires_at: Math.floor(Date.now() / 1000) + Math.max(STRIPE_MINIMUM_MINUTES, env.CHECKOUT_MINUTES) * 60,
    success_url: `${env.SITE_URL}/thanks`, cancel_url: `${env.SITE_URL}/cancel?code=${returnCode}${fromCart ? '&cart=1' : ''}`,
  })
  const { id, url } = openedSession.parse(session)
  return { reference: id, url }
}

/** Ends a checkout. Takes its session id. False if Stripe refuses, because it is not open any more or this key does not know it. Throws if Stripe cannot be reached or its answer cannot be read. */
export async function endCheckout(reference: string): Promise<boolean> {
  try { return retrievedSession.parse(await stripe.checkout.sessions.expire(reference)).status === 'expired' }
  catch (error) { if (error instanceof Stripe.errors.StripeInvalidRequestError) return false; throw error }
}

/** Turns a finished checkout into news. Takes Stripe's session, unchecked. Throws if it cannot be read. */
function completed(object: unknown): News {
  const session = completedSession.parse(object)
  // A checkout can finish before the money arrives. Only a paid one counts.
  if (session.payment_status !== 'paid') return { kind: 'unpaid', reference: session.id }
  const shipping = session.collected_information?.shipping_details
  const address = shipping?.address
  return {
    kind: 'paid',
    reference: session.id,
    email: session.customer_details?.email,
    shipping: { name: shipping?.name, line1: address?.line1, line2: address?.line2, city: address?.city, state: address?.state, postalCode: address?.postal_code, country: address?.country },
  }
}

/**
 * Asks Stripe what became of a checkout, for when its message may have been missed. Takes the session id.
 * Returns null while the page is still open. Throws if Stripe cannot be reached, does not know the session
 * or answers with something that cannot be read.
 */
export async function lookUpCheckout(reference: string): Promise<News | null> {
  const session = await stripe.checkout.sessions.retrieve(reference)
  const { status } = retrievedSession.parse(session)
  if (status === 'open') return null
  return status === 'expired' ? { kind: 'expired', reference } : completed(session)
}

/**
 * Reads a message sent to the webhook. Takes the raw body and the `stripe-signature` header.
 * Returns 'bad-signature' when Stripe did not sign it, and null when it is signed but nothing the store records.
 * Throws if a signed message cannot be read.
 */
export function readMessage(body: string, signature: string): News | 'bad-signature' | null {
  let event: Stripe.Event
  try {
    event = stripe.webhooks.constructEvent(body, signature, env.STRIPE_WEBHOOK_SECRET)
  } catch (error) {
    if (error instanceof Stripe.errors.StripeSignatureVerificationError) return 'bad-signature'
    throw error
  }
  if (event.type === 'checkout.session.expired') return { kind: 'expired', reference: endedSession.parse(event.data.object).id }
  return event.type === 'checkout.session.completed' ? completed(event.data.object) : null
}
