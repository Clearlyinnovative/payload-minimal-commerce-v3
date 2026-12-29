// What the shop's routes share: starting Payload when the database may be away, and answers that no cache keeps.
import config from '@payload-config'
import { getPayload, type BasePayload } from 'payload'
import { errorKind } from './buy'

/** A JSON answer that no cache may keep, because it can hold the return code, which ends a shopper's checkout. Takes the body and the status. */
export const answer = (body: object, status = 200): Response => Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } })

/**
 * Payload, or null when it cannot start, for example because the database is down. Takes the route's name for the log.
 * The store's logger is part of Payload, so this failure goes to the console.
 */
export async function openStore(route: string): Promise<BasePayload | null> {
  try {
    return await getPayload({ config })
  } catch (error) {
    console.error(`${route}: the store could not start: ${errorKind(error)}`)
    return null
  }
}
