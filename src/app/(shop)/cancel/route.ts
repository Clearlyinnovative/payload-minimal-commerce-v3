// /cancel ends a checkout a shopper left. GET is Stripe's back arrow, POST is the shop page after the browser's Back button.
import { env } from '@/env'
import { cancelSale, leaveCheckout } from '@/store/buy'
import { answer, openStore } from '@/store/http'
import { cancelRequest } from '@/store/schemas'

/** Where Stripe's back arrow leads. Always sends the shopper on: to the cart (`cart` in the query), the product page or the home page. */
export async function GET(request: Request): Promise<Response> {
  const payload = await openStore('/cancel')
  const query = new URL(request.url).searchParams
  const location = payload ? await cancelSale(payload, query.get('code'), query.has('cart')) : env.SITE_URL
  // Written by hand, because `Response.redirect` adds a slash to the home address.
  return new Response(null, { status: 303, headers: { Location: location, 'Cache-Control': 'no-store' } })
}

/**
 * Takes `{ returnCode }` as JSON. Answers 200 `{ ended }`, false also for an unknown or used code.
 * 400: not a return code. 502: it cannot be known now, so the caller should keep the code and try again.
 */
export async function POST(request: Request): Promise<Response> {
  const input = cancelRequest.safeParse(await request.json().catch(() => null))
  if (!input.success) return answer({ error: 'bad-request' }, 400)
  const payload = await openStore('/cancel')
  const ended = payload ? await leaveCheckout(payload, input.data.returnCode) : null
  return ended === null ? answer({ error: 'try-again' }, 502) : answer({ ended })
}
