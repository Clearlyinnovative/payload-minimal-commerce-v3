// A sale from start to end. An order's status changes only on Stripe's word, except when the shopper never got the payment page's address.
import { randomBytes } from 'node:crypto'
import type { BasePayload } from 'payload'
import { z } from 'zod'
import { env } from '../env'
import type { Order } from '../payload-types'
import { endCheckout, lookUpCheckout, openCheckout, type News } from './payments'
import { returnCodeShape, type Line, type Short } from './schemas'
import { newOrderNumber } from './orders'
import { countLeft, lockForSale } from './stock'
import { DEFAULT_NAME } from './variants'

// Stripe puts the kind of error in `type`.
const safeFields = z.object({ type: z.string(), code: z.string(), param: z.string(), requestId: z.string() }).partial()

/**
 * Names an error for the log without its message, which can hold an email, an address, a return code or part of a key.
 * A database error's message repeats the query's values, and so does the top of its stack. Takes anything that was
 * thrown. Returns Stripe's codes, or the class, code and stack lines. Never throws.
 */
export function errorKind(error: unknown): string {
  if (error instanceof z.ZodError) return `ZodError at ${error.issues.map((issue) => issue.path.join('.')).join(', ')}`
  const own = safeFields.safeParse(error).data
  if (own?.type?.startsWith('Stripe')) return [own.type, own.code, own.param, own.requestId].filter(Boolean).join(' ')
  if (!(error instanceof Error)) return 'unknown error'
  // A database error carries Postgres's code on its cause.
  const code = own?.code ?? safeFields.safeParse(error.cause).data?.code
  // The message is cut out first: a value in it can look like a line of the stack.
  const where = (error.stack ?? '').replace(error.message, '').split('\n').filter((line) => /^\s+at /.test(line))
  return [[error.constructor.name, code].filter(Boolean).join(' '), ...where].join('\n')
}

/**
 * Holds every line with one pending order, in its own transaction, or holds nothing. Takes lines that are already
 * checked, with no variant twice. Returns the order, or what ran out: a variant that may not be bought counts as
 * none left. Throws if the database fails.
 */
async function hold(payload: BasePayload, lines: Line[], returnCode: string): Promise<{ order: Order } | { short: Short[] }> {
  const transactionID = await payload.db.beginTransaction()
  if (transactionID === null) throw new Error('The store needs database transactions')
  const req = { transactionID }
  try {
    const ids = lines.map((line) => line.variant)
    const sellable = await lockForSale(payload, req, ids)
    // Separate statements on purpose: the counts must start after the locks are held.
    const short: Short[] = []
    for (const { variant, quantity } of lines) {
      const left = sellable.has(variant) ? await countLeft(payload, req, variant) : 0
      if (left < quantity) short.push({ variant, left })
    }
    if (short.length) {
      await payload.db.rollbackTransaction(transactionID)
      return { short }
    }
    const { docs } = await payload.find({
      collection: 'variants', where: { id: { in: ids } }, req, depth: 1, pagination: false,
      select: { product: true, sku: true, name: true, price: true }, populate: { products: { title: true } },
    })
    // A copy of what is sold, in the cart's order, so later edits do not rewrite past sales.
    const sold = lines.map(({ variant: id, quantity }) => {
      const variant = docs.find((doc) => doc.id === id)
      if (typeof variant?.product !== 'object') throw new Error('A locked variant could not be read')
      return { variant: id, sku: variant.sku, title: variant.product.title, variantName: variant.name, unitPrice: variant.price, quantity }
    })
    const total = sold.reduce((sum, line) => sum + line.unitPrice * line.quantity, 0)
    const data = { orderNumber: newOrderNumber(), lines: sold, total, status: 'pending' as const, returnCode }
    const order = await payload.create({ collection: 'orders', req, depth: 0, data })
    await payload.db.commitTransaction(transactionID)
    return { order }
  } catch (error) {
    await payload.db.rollbackTransaction(transactionID)
    throw error
  }
}

/** Puts all of an order's items back on sale after its checkout failed to open. Takes the order and Stripe's session id, if there is one. Logs a failure instead of throwing. */
async function giveUp(payload: BasePayload, order: Order, reference: string | undefined): Promise<void> {
  const which = `Order ${order.orderNumber}`
  // The shopper never got the address. Ending the checkout too means nothing payable is left behind.
  try {
    if (reference && !(await endCheckout(reference))) payload.logger.warn(`${which}: Stripe says the unused checkout is not open.`)
  } catch (error) {
    payload.logger.error(`${which}: the unused checkout was not ended: ${errorKind(error)}`)
  }
  try {
    await payload.update({ collection: 'orders', id: order.id, depth: 0, data: { status: 'expired' } })
  } catch (error) {
    payload.logger.error(`${which}: could not be marked expired: ${errorKind(error)}`)
  }
}

/**
 * Sells: holds every line, opens Stripe's page and saves its session id on the order. Stripe is called only after the
 * hold is committed, so no lock waits on the network.
 * Takes lines that are already checked, and whether they came from the cart. Returns the page's address with the
 * order's return code, or why there is no page: what ran out, or that Stripe's page did not open. The code can end
 * this one checkout: give it to this shopper only, and never log it. Throws if the database fails before there is an order.
 */
export async function startSale(payload: BasePayload, lines: Line[], fromCart: boolean): Promise<{ url: string; returnCode: string } | { error: 'sold-out'; short: Short[] } | { error: 'checkout-failed' }> {
  const returnCode = randomBytes(32).toString('hex')
  const held = await hold(payload, lines, returnCode)
  if ('short' in held) return { error: 'sold-out', short: held.short }
  const { order } = held
  let reference: string | undefined
  try {
    const checkout = await openCheckout(order, returnCode, fromCart)
    reference = checkout.reference
    await payload.update({ collection: 'orders', id: order.id, depth: 0, data: { paymentReference: reference } })
    return { url: checkout.url, returnCode }
  } catch (error) {
    payload.logger.error(`Order ${order.orderNumber}: the checkout did not open: ${errorKind(error)}`)
    await giveUp(payload, order, reference)
    return { error: 'checkout-failed' }
  }
}

/** What a paid order lacks for sending it. Takes the payment's news. */
const missingFrom = ({ email, shipping }: Extract<News, { kind: 'paid' }>): string =>
  [!shipping?.name && 'name', !shipping?.line1 && 'address line', !email && 'email'].filter(Boolean).join(', ')

/**
 * Records what Stripe says about a checkout. The order is found by Stripe's session id, never by order number.
 * Takes that news and returns nothing. Repeats, unknown checkouts and unpaid ones change nothing.
 * A late "expired" never undoes "paid". A late "paid" is recorded on an expired order, because the money was taken.
 * A payment without a name, address line or email is recorded all the same, and logged as an error.
 * Throws if the order cannot be read or saved, so that Stripe sends the message again.
 */
export async function recordNews(payload: BasePayload, news: News): Promise<void> {
  const [order] = (await payload.find({ collection: 'orders', where: { paymentReference: { equals: news.reference } }, limit: 1, depth: 0 })).docs
  if (!order) {
    // It belongs to another app on the same Stripe account, or to a deleted demo order.
    payload.logger.warn(`No order has the checkout ${news.reference}, so nothing changed.`)
    return
  }
  if (news.kind === 'unpaid') {
    payload.logger.warn(`Order ${order.orderNumber}: Stripe says the checkout is complete but not paid, so the order was not changed.`)
    return
  }
  const paid = news.kind === 'paid'
  try {
    const { docs, errors } = await payload.update({
      collection: 'orders', depth: 0,
      where: { and: [{ paymentReference: { equals: news.reference } }, { status: paid ? { not_equals: 'paid' } : { equals: 'pending' } }] },
      data: paid ? { status: 'paid', email: news.email, shipping: news.shipping } : { status: 'expired' },
    })
    // An update with `where` reports failures here instead of throwing.
    if (errors.length) throw new Error(`Order ${order.orderNumber} was not saved`)
    // Only the call that recorded the payment says what is wrong with it.
    if (news.kind !== 'paid' || !docs.length) return
    if (order.status === 'expired') payload.logger.error(`Order ${order.orderNumber} was paid after it expired. Check the stock.`)
    const missing = missingFrom(news)
    if (missing) payload.logger.error(`Order ${order.orderNumber}: paid, but Stripe sent it without ${missing}. Look the payment up in Stripe.`)
  } catch (error) {
    payload.logger.error(`Order ${order.orderNumber}: could not be marked ${news.kind}: ${errorKind(error)}`)
    throw error
  }
}

/** The product page a single purchase came from, going by the order's first line, with the variant preselected. The home page if it was deleted. A hidden product's page answers 404. Throws if the database fails. */
async function pageOf(payload: BasePayload, order: Order): Promise<string> {
  const id = order.lines[0]?.variant
  if (typeof id !== 'string') return env.SITE_URL
  const variant = await payload.findByID({ collection: 'variants', id, depth: 1, populate: { products: { slug: true } }, disableErrors: true })
  if (typeof variant?.product !== 'object') return env.SITE_URL
  // A SKU holds only characters that are safe in an address.
  const query = variant.name === DEFAULT_NAME ? '' : `?variant=${variant.sku}`
  return `${env.SITE_URL}/products/${variant.product.slug}${query}`
}

/** The order whose return code this is, or nothing. Takes the code unchecked. Throws if the database fails. */
async function orderByCode(payload: BasePayload, code: unknown): Promise<Order | undefined> {
  const returnCode = returnCodeShape.safeParse(code)
  if (!returnCode.success) return undefined
  return (await payload.find({ collection: 'orders', where: { returnCode: { equals: returnCode.data } }, limit: 1, depth: 0 })).docs[0]
}

/**
 * Ends the checkout a shopper left, and releases its items only when Stripe confirms that it ended.
 * Takes the order. Returns true when this call ended it, false when there was nothing to end: the order is not
 * waiting, or Stripe says the checkout is not open, for example because it was paid. Throws if Stripe cannot be
 * reached or the order cannot be saved.
 */
async function release(payload: BasePayload, { orderNumber, status, paymentReference }: Order): Promise<boolean> {
  if (status !== 'pending' || !paymentReference) return false
  if (!(await endCheckout(paymentReference))) {
    payload.logger.warn(`Order ${orderNumber}: Stripe says the checkout is not open, so nothing changed.`)
    return false
  }
  await recordNews(payload, { kind: 'expired', reference: paymentReference })
  return true
}

/**
 * Handles Stripe's back arrow. Releases the items only once Stripe confirms that the checkout ended.
 * Takes the `code` from the link, unchecked, and whether the checkout came from the cart. Returns the address to send
 * the shopper to: the cart, or else the product page with the variant preselected, or the home page for an unknown
 * code or when the page cannot be found out. Never throws: a failure is logged and the items stay held.
 */
export async function cancelSale(payload: BasePayload, code: unknown, fromCart: boolean): Promise<string> {
  let location: string = fromCart ? `${env.SITE_URL}/cart` : env.SITE_URL
  let which = 'A cancel link'
  try {
    const order = await orderByCode(payload, code)
    if (!order) {
      payload.logger.warn('A cancel link with an unknown return code changed nothing.')
      return location
    }
    which = `Order ${order.orderNumber}`
    if (!fromCart) location = await pageOf(payload, order)
    await release(payload, order)
  } catch (error) {
    payload.logger.error(`${which}: cancelling failed, so nothing changed: ${errorKind(error)}`)
  }
  return location
}

/**
 * For a shopper who came back to the shop without Stripe's back arrow. Takes the return code from /buy's answer.
 * Returns true when this call ended the checkout, and false when there was nothing to end, which includes unknown
 * and used codes, so the answer tells an outsider nothing. Returns null when it cannot be known now: the failure
 * is logged and the items stay held. Never throws.
 */
export async function leaveCheckout(payload: BasePayload, returnCode: string): Promise<boolean | null> {
  let which = 'A request to leave a checkout'
  try {
    const order = await orderByCode(payload, returnCode)
    if (!order) return false
    which = `Order ${order.orderNumber}`
    return await release(payload, order)
  } catch (error) {
    payload.logger.error(`${which}: the checkout could not be ended: ${errorKind(error)}`)
    return null
  }
}

/**
 * Settles one overdue order on Stripe's word: ends its checkout, or, when Stripe refuses, records what became of it.
 * Takes a pending order's number and its session id. Returns false, and logs why, when Stripe refuses to end a checkout
 * that it says is open. Throws if Stripe cannot be reached or the order cannot be saved.
 */
async function settle(payload: BasePayload, orderNumber: string, reference: string): Promise<boolean> {
  const news: News | null = (await endCheckout(reference)) ? { kind: 'expired', reference } : await lookUpCheckout(reference)
  if (!news) {
    payload.logger.error(`Order ${orderNumber}: Stripe would not end the checkout, which is still open, so nothing changed.`)
    return false
  }
  await recordNews(payload, news)
  if (news.kind === 'expired') payload.logger.info(`Order ${orderNumber}: Stripe says the checkout ended without payment.`)
  if (news.kind === 'paid') payload.logger.info(`Order ${orderNumber}: Stripe says the checkout was paid.`)
  return true
}

/**
 * Settles every pending order older than CHECKOUT_MINUTES that has a checkout, oldest first. Their items are
 * never released by the clock alone: the shopper could still pay, and they would be sold twice. Safe to run at any time,
 * twice at once and beside Stripe's messages. Returns how many orders could not be settled; each is logged and
 * stays as it is for the next run. Throws if the orders cannot be read.
 */
export async function checkOrders(payload: BasePayload): Promise<number> {
  const before = new Date(Date.now() - env.CHECKOUT_MINUTES * 60_000).toISOString()
  // Without a session id there is nothing to ask Stripe about. Such an order stops holding stock by itself.
  const { docs } = await payload.find({
    collection: 'orders', depth: 0, pagination: false, sort: 'createdAt',
    where: { and: [{ status: { equals: 'pending' } }, { paymentReference: { exists: true } }, { createdAt: { less_than: before } }] },
  })
  let failed = 0
  for (const { orderNumber, paymentReference } of docs) {
    if (!paymentReference) continue
    try {
      if (!(await settle(payload, orderNumber, paymentReference))) failed += 1
    } catch (error) {
      failed += 1
      payload.logger.error(`Order ${orderNumber}: could not be checked and was left as it is: ${errorKind(error)}`)
    }
  }
  payload.logger.info(`orders:check: ${docs.length} overdue, ${failed} failed.`)
  return failed
}
