// Stock left is counted from the orders each time, never stored, so it cannot drift.
import { sql } from '@payloadcms/db-postgres'
import type { BasePayload } from 'payload'
import { dbFor, shareTurn, type Req } from './db'

/**
 * Counts what is left of a variant, in items: its total stock, minus everything in paid orders and live pending orders.
 * A pending order is live while it has a session id, or is under five minutes old.
 * Never below 0, and 0 for a missing variant. Inside a transaction pass its `req`, or it waits for a second
 * connection and a busy store hangs. Outside one pass `{}`. Before selling, call `lockForSale` first. Throws if the database fails.
 */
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

const list = (ids: string[]) => sql.join(ids.map((id) => sql`${id}`), sql`, `)

/**
 * Locks what a sale of these variants needs until the transaction ends: a share of the products and variants turns,
 * then the products shared, then the variants. So no product or variant is edited or deleted during a sale, buyers of
 * one variant go one at a time, and buyers of different variants do not wait for each other. Rows are locked in id
 * order, so two carts that share items cannot each hold what the other is waiting for.
 * Takes at least one variant id. Returns those that may be sold: not those missing, switched off or in a product
 * that is not for sale. Call it inside a transaction: without one nothing stays locked. Throws if the database fails.
 */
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
