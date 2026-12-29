// Transactions and turns. A turn is a named lock that a transaction keeps until it ends. A change takes one for itself,
// with `takeTurn`. A sale takes it shared, with `shareTurn`, so sales never wait for each other but a change and a sale
// never run together. A change locks in this order: the products turn, product rows, the variants turn, variant rows.
// A sale takes its share of both turns first, then the rows. The two cannot block each other, because whoever locks a
// product row before the variants turn already holds the products turn, and no sale runs beside that.
import { sql, type PostgresAdapter } from '@payloadcms/db-postgres'
import type { BasePayload, CollectionBeforeOperationHook, PayloadRequest } from 'payload'

/** The part of a request that says which transaction is open. */
export type Req = Pick<Partial<PayloadRequest>, 'transactionID'>

/** The open transaction for this request, or the pool when there is none. */
export async function dbFor(payload: BasePayload, req: Req): Promise<PostgresAdapter['drizzle']> {
  const id = await req.transactionID
  const session = id == null ? undefined : payload.db.sessions?.[id]
  return session ? (session.db as PostgresAdapter['drizzle']) : payload.db.drizzle
}

/**
 * Waits until no other transaction holds this collection's turn, then keeps it until this transaction ends.
 * Call it inside a transaction: without one the turn is given up at once. Throws if the database fails.
 */
export async function takeTurn(payload: BasePayload, req: Req, collection: string): Promise<void> {
  await (await dbFor(payload, req)).execute(sql`SELECT pg_advisory_xact_lock(hashtext(${collection}))`)
}

/**
 * Takes a share of a collection's turn until this transaction ends. Waits while a transaction holds the turn itself,
 * or is in line for it, but not for others that share it. Call it inside a transaction. Throws if the database fails.
 */
export async function shareTurn(payload: BasePayload, req: Req, collection: string): Promise<void> {
  await (await dbFor(payload, req)).execute(sql`SELECT pg_advisory_xact_lock_shared(hashtext(${collection}))`)
}

/**
 * Edits to one collection go one at a time, because Payload reads a whole record and later writes the whole record back.
 * A collection that uses this hook and lets people delete must take the same turn in `beforeDelete`: an edit that had
 * already read the record would otherwise write it back after the delete. Only the demo reset deletes orders, so they don't.
 */
export const oneEditAtATime: CollectionBeforeOperationHook = async ({ args, collection, operation, req }) => {
  if (operation === 'update') await takeTurn(req.payload, req, collection.slug)
  return args
}
