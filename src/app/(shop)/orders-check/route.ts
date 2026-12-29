// GET /orders-check: the same work as `npm run orders:check`, for a host that can call an address on a schedule but can't run a command.
import { createHash, timingSafeEqual } from 'node:crypto'
import { env } from '@/env'
import { checkOrders, errorKind } from '@/store/buy'
import { openStore } from '@/store/http'

const digest = (text: string): Buffer => createHash('sha256').update(text).digest()
const reply = (status: number): Response => new Response(null, { status, headers: { 'Cache-Control': 'no-store' } })

/**
 * Settles overdue orders for a caller that sends `Authorization: Bearer <CRON_SECRET>`, as Vercel does. 200: done.
 * 401: the secret is wrong, or none is set. 500: something could not be settled, or the store could not start. The log says what.
 */
export async function GET(request: Request): Promise<Response> {
  const sent = request.headers.get('authorization') ?? ''
  // Digests have one length, and comparing them takes the same time however much of a guess is right.
  if (!env.CRON_SECRET || !timingSafeEqual(digest(sent), digest(`Bearer ${env.CRON_SECRET}`))) return reply(401)
  const payload = await openStore('/orders-check')
  if (!payload) return reply(500)
  try {
    return reply((await checkOrders(payload)) ? 500 : 200)
  } catch (error) {
    payload.logger.error(`/orders-check failed: ${errorKind(error)}`)
    return reply(500)
  }
}
