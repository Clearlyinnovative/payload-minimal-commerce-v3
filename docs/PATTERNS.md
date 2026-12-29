# The tricky parts

The pieces of code that protect money and stock, and why they look as they do. Each excerpt is copied from the file in its heading. The numbers match the rules in [AGENTS.md](../AGENTS.md). The tables behind them are in [DATABASE.md](DATABASE.md).

## One edit at a time: `src/store/db.ts` (rules 7 and 11)

Payload reads a whole record, runs hooks, then writes the whole record back. When an admin saved an order while its payment was arriving, the save put the old status back and the payment was lost. Two edits of a product at the same moment lost a restock the same way. The hook makes edits to one collection take turns. It is in `hooks.beforeOperation` of products, variants and orders: a restock is an edit to a variant.

```ts
/** The open transaction for this request, or the pool when there is none. */
export async function dbFor(payload: BasePayload, req: Req): Promise<PostgresAdapter['drizzle']> {
  const id = await req.transactionID
  const session = id == null ? undefined : payload.db.sessions?.[id]
  return session ? (session.db as PostgresAdapter['drizzle']) : payload.db.drizzle
}
```

The `as` is needed because Payload types a session's database loosely.

```ts
export async function takeTurn(payload: BasePayload, req: Req, collection: string): Promise<void> {
  await (await dbFor(payload, req)).execute(sql`SELECT pg_advisory_xact_lock(hashtext(${collection}))`)
}
```

```ts
export const oneEditAtATime: CollectionBeforeOperationHook = async ({ args, collection, operation, req }) => {
  if (operation === 'update') await takeTurn(req.payload, req, collection.slug)
  return args
}
```

A collection with this hook and deletes must take the same turn before deleting, or an edit that had already read the record would write it back afterwards.

A sale takes the products and variants turns shared, so that it never runs beside a change:

```ts
export async function shareTurn(payload: BasePayload, req: Req, collection: string): Promise<void> {
  await (await dbFor(payload, req)).execute(sql`SELECT pg_advisory_xact_lock_shared(hashtext(${collection}))`)
}
```

## Stock is counted: `src/store/stock.ts` (rules 2 and 3)

`countLeft` is used twice: when buying, and by the `afterRead` hook of the variant's virtual field `left`. It takes `req`, so that the count uses the open transaction. If it used the general pool instead, buyers at once would each hold a connection and wait for another, and the store would hang.

```ts
export async function countLeft(payload: BasePayload, req: Req, variantId: string): Promise<number> {
  const db = await dbFor(payload, req)
  // A pending order with no payment reference never gave its shopper a payment address, so nobody can pay it. After five minutes it stops holding stock.
  const { rows } = await db.execute(sql`
    SELECT v.total_stock - COALESCE((
      SELECT SUM(l.quantity) FROM orders_lines l JOIN orders o ON o.id = l._parent_id
      WHERE l.variant_id = v.id AND (o.status = 'paid' OR (o.status = 'pending'
        AND (o.payment_reference IS NOT NULL OR o.created_at > now() - interval '5 minutes')))
    ), 0) AS left FROM variants v WHERE v.id = ${variantId}`)
  return Math.max(0, Number(rows[0]?.['left'] ?? 0))
}
```

```ts
export async function lockForSale(payload: BasePayload, req: Req, variantIds: string[]): Promise<Set<string>> {
  await shareTurn(payload, req, 'products')
  await shareTurn(payload, req, 'variants')
  const db = await dbFor(payload, req)
  const products = await db.execute(sql`
    SELECT id FROM products WHERE id IN (SELECT product_id FROM variants WHERE id IN (${list(variantIds)})) AND for_sale
    ORDER BY id FOR SHARE`)
  if (!products.rows.length) return new Set()
  // NO KEY: saving an order writes its lines again, and Postgres then holds on to each line's variant for a moment, in
  // the order of the lines. A plain FOR UPDATE would wait for that, and the two could wait for each other.
  const variants = await db.execute(sql`
    SELECT id FROM variants WHERE id IN (${list(variantIds)}) AND active AND product_id IN (${list(products.rows.map((row) => String(row['id'])))})
    ORDER BY id FOR NO KEY UPDATE`)
  return new Set(variants.rows.map((row) => String(row['id'])))
}
```

`list` writes the ids into the query as parameters. A sale of one item and a sale of a whole cart go through the same code. Why it looks like this:

- **A share of the turns first.** A change in the admin takes a [turn](#one-edit-at-a-time-srcstoredbts-rules-7-and-11) for itself, and a bulk edit or delete changes several rows in an order of its own. A sale that locks several rows could then hold one row the change wants, and want one it holds. Because every sale shares the turns, a change and a sale never run together, while sales don't wait for each other.
- **The products next, `FOR SHARE`.** Many buyers can hold a shared lock at once, so buyers of different variants don't wait for each other. Saving or deleting the product needs a stronger lock.
- **Then the variants, `FOR NO KEY UPDATE`.** Only buyers of the same variant take turns, which is what stops the last one being sold twice. A plain `FOR UPDATE` would also stand in the way of the check Postgres makes when an order's lines are written, and saving an order whose lines are in another order could then deadlock with a sale.
- **In id order.** Two carts that share items lock them in the same order, so one waits for the other instead of each waiting for ever.
- **The same order for every change.** Products turn, product rows, variants turn, variant rows. Saving a product changes the product and then its variants, and every delete follows the same order. A sale takes its share of both turns first, then the rows. That is safe because whoever locks a product row before the variants turn already holds the products turn, and no sale runs beside that.

The counts are later statements, run after the locks are held. That works because the store's transactions are `read committed`, set in `payload.config.ts`: a stricter level would count the stock as it was before the wait.

## Holding the item: `src/store/buy.ts` (rules 1 and 3)

Inside `hold`, after the transaction starts:

```ts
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
```

Every line is counted before anything is written, so a cart is held whole or not at all. Each price comes from the variant in the database, never from the browser and never from `newVariantPrice`. The browser names a variant by its id, never by its SKU, because the owner can change a SKU. A variant may appear only once in a request, or each copy would be counted against the same stock: the ids are made lowercase before that check, in `schemas.ts`. Only after the transaction is committed is Stripe asked for a page.

## Recording what Stripe says: `src/store/buy.ts` (rules 4, 5 and 6)

`recordNews` takes what Stripe says about one checkout. It finds the order by `paymentReference`, never by the order number in the message: a laptop and a live demo can share one Stripe account, and only Stripe's session id is sure to belong to one order in one database.

```ts
    const { docs, errors } = await payload.update({
      collection: 'orders', depth: 0,
      where: { and: [{ paymentReference: { equals: news.reference } }, { status: paid ? { not_equals: 'paid' } : { equals: 'pending' } }] },
      data: paid ? { status: 'paid', email: news.email, shipping: news.shipping } : { status: 'expired' },
    })
    // An update with `where` reports failures here instead of throwing.
    if (errors.length) throw new Error(`Order ${order.orderNumber} was not saved`)
```

The `where` means repeats and late messages change nothing. A payment for an order that is already `expired` is still recorded, because the money was taken, and logged as an error so the owner checks the stock. Without the last line, a failed save would answer 200 and Stripe would never send the message again.

## Stripe: `src/store/payments.ts` (rule 12)

The client is made with `{ timeout: 10_000, maxNetworkRetries: 1 }`. The store sets no idempotency key: the library makes a random one for its retries. A key built from your own records can send a shopper to an old checkout, since [Stripe remembers keys for at least 24 hours](https://docs.stripe.com/api/idempotent_requests).

```ts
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
```

The order number is sent twice. `client_reference_id` puts it on the checkout session. `payment_intent_data` puts it on the payment, which is what the owner looks at in Stripe. The store never reads either to find an order (rule 5).

`env.SHIPPING_COUNTRIES as Country[]` is the other type assertion the store needs. Why the page lasts this long is in [How long items are held](SPEC.md#how-long-items-are-held). Stripe [removed `payment_method_types`](https://docs.stripe.com/changelog/endive/2026-09-30/remove-payment-method-types-checkout-sessions) in the API version that the pinned library uses. Many examples online still have it.

```ts
export async function endCheckout(reference: string): Promise<boolean> {
  try { return retrievedSession.parse(await stripe.checkout.sessions.expire(reference)).status === 'expired' }
  catch (error) { if (error instanceof Stripe.errors.StripeInvalidRequestError) return false; throw error }
}
```

An item is released only when this says yes. A message is read with `stripe.webhooks.constructEvent` on the raw body, never on parsed JSON, because the signature covers the exact text.

## Overdue orders: `src/store/buy.ts` (rule 4)

`orders:check` asks Stripe to end each overdue checkout. If Stripe refuses, it asks what happened and records that.

```ts
  const news: News | null = (await endCheckout(reference)) ? { kind: 'expired', reference } : await lookUpCheckout(reference)
```

## Deleting: `src/store/products.ts` and `variants.ts`

A sold item must stay in the records, so a product or variant with orders is never deleted. Each guard is a `beforeDelete` hook. It takes the turns and locks first, so nobody can buy the item between the check and the delete, and it locks the product before anything else, as buying does.

```ts
      async ({ req, id }) => {
        // The turns are taken in the same order everywhere: products, then the product's row, then variants.
        await takeTurn(req.payload, req, 'products')
        const db = await dbFor(req.payload, req)
        // The lock stops someone from buying the product between the check and the delete.
        await db.execute(sql`SELECT id FROM products WHERE id = ${id} FOR UPDATE`)
        const where: Where = { product: { equals: id } }
        const { docs } = await req.payload.find({ collection: 'variants', where, req, depth: 0, pagination: false, select: { sku: true } })
        const sales = docs.length ? await req.payload.count({ collection: 'orders', where: { 'lines.variant': { in: docs.map((variant) => variant.id) } }, req }) : undefined
        if (sales?.totalDocs) throw new APIError('This product has orders. Hide it instead.', 409, null, true)
        await takeTurn(req.payload, req, 'variants')
        // Straight to the database: the variants' own hook would refuse to delete the last one.
        await req.payload.db.deleteMany({ collection: 'variants', where, req })
      },
```

```ts
      async ({ req, id }) => {
        await takeTurn(req.payload, req, 'products')
        const db = await dbFor(req.payload, req)
        // The product first, as when selling, so nobody buys this between the check and the delete and nothing deadlocks.
        const { rows } = await db.execute(sql`SELECT id FROM products WHERE id = (SELECT product_id FROM variants WHERE id = ${id}) FOR UPDATE`)
        await takeTurn(req.payload, req, 'variants')
        const sales = await req.payload.count({ collection: 'orders', where: { 'lines.variant': { equals: id } }, req })
        if (sales.totalDocs) throw new APIError('This variant has orders. Switch it off instead.', 409, null, true)
        const siblings = await req.payload.count({ collection: 'variants', where: { product: { equals: rows[0]?.['id'] } }, req })
        if (siblings.totalDocs <= 1) throw new APIError('A product needs at least one variant. Switch it off instead.', 409, null, true)
      },
```

## Saving an order and deleting a photo: `src/store/orders.ts` and `src/collections/media.ts`

Two changes write to variants without being edits of variants, so they join the turns as well.

Saving an order writes its lines again, and Postgres then holds each line's variant until the save ends. A bulk edit of variants holds them in another order. So every update of an order takes a share of the variants turn, which the bulk edit holds for itself:

```ts
const keepVariantsStill: CollectionBeforeOperationHook = async ({ args, operation, req }) => {
  if (operation === 'update') await shareTurn(req.payload, req, 'variants')
  return args
}
```

Deleting a photo empties the fields of the products and variants that show it, so it takes their turns, in the usual order:

```ts
beforeDelete: [
  async ({ req }) => {
    await takeTurn(req.payload, req, 'products')
    await takeTurn(req.payload, req, 'variants')
  },
],
```

## Traps with no code here

- **Whole numbers:** a custom `validate` on a number field replaces Payload's own `min` check. `wholeNumber` in `schemas.ts` checks both.
- **Locked order fields:** fields the store sets have `access: { update: () => false }`. The store's own code isn't affected, because the Local API skips access rules. `returnCode` is also `hidden` and never read.
- **Reading for shoppers:** `payload.find` returns hidden products unless you pass `overrideAccess: false` ([docs](https://payloadcms.com/docs/local-api/access-control)).
- **Frozen pages:** without `dynamic = 'force-dynamic'`, the build turns the product list into a fixed page. The development server doesn't show this, only `npm run build` does.
- **Product data in a script tag:** `productMarkup` escapes `<`, so that text an owner types can't end the tag.
- **Database changes:** `push: false` and migrations everywhere. Payload [warns against mixing the two](https://payloadcms.com/docs/database/migrations).
- **Scripts:** `payload run` stops as soon as the script file has loaded, so `await` everything at the top level.
