// Makes the first admin, and only when there is none.
// Making it and deleting admins take turns, so two at once can't make two first admins or delete the last two.
import type { BasePayload } from 'payload'
import { takeTurn, type Req } from '../store/db'

/** Says whether any admin exists. Throws if the database can't be asked. */
export async function hasAdmin(payload: BasePayload, req?: Req): Promise<boolean> {
  return (await payload.count({ collection: 'admins', req })).totalDocs > 0
}

/**
 * Makes the first admin. Returns false, and changes nothing, when an admin already exists.
 * Throws if Payload refuses the email or password, or the database fails. It skips access rules, so only code run by the owner may call it.
 */
export async function createFirstAdmin(payload: BasePayload, data: { email: string; password: string }): Promise<boolean> {
  const transactionID = await payload.db.beginTransaction()
  if (transactionID === null) throw new Error('The store needs database transactions')
  const req = { transactionID }
  try {
    // Lock first, then count: two runs at the same moment would otherwise both see no admin.
    await takeTurn(payload, req, 'admins')
    if (await hasAdmin(payload, req)) {
      await payload.db.rollbackTransaction(transactionID)
      return false
    }
    await payload.create({ collection: 'admins', data, req })
    await payload.db.commitTransaction(transactionID)
    return true
  } catch (error) {
    await payload.db.rollbackTransaction(transactionID)
    throw error
  }
}
