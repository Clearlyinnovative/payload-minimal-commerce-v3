// POST /stripe-webhook: what Stripe says about checkouts. Only a signed message is believed.
import { errorKind, recordNews } from '@/store/buy'
import { openStore } from '@/store/http'
import { readMessage } from '@/store/payments'

/** Receives Stripe's messages. 200: recorded or not ours. 400: not signed by Stripe. 500: Stripe should send it again. */
export async function POST(request: Request): Promise<Response> {
  const payload = await openStore('/stripe-webhook')
  if (!payload) return new Response(null, { status: 500 })
  try {
    // The signature covers the exact text that was sent, so never parse it first.
    const news = readMessage(await request.text(), request.headers.get('stripe-signature') ?? '')
    if (news === 'bad-signature') {
      payload.logger.warn('A message without a valid Stripe signature was refused.')
      return new Response(null, { status: 400 })
    }
    if (news) await recordNews(payload, news)
    return new Response(null, { status: 200 })
  } catch (error) {
    payload.logger.error(`A Stripe message was not recorded: ${errorKind(error)}`)
    return new Response(null, { status: 500 })
  }
}
