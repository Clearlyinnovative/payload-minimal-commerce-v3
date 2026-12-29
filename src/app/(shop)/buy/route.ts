// POST /buy: checks the request and starts a sale. It takes variant ids and quantities, never a price.
import { errorKind, startSale } from '@/store/buy'
import { answer, openStore } from '@/store/http'
import { buyRequest } from '@/store/schemas'

/**
 * Starts a sale of a cart, or of one line. Answers 200 with the address of Stripe's payment page and the return code.
 * 400: not a cart or a line. 409: something ran out, listed in `short`. 502: Stripe's page did not open. 500: the store
 * failed before it had an order.
 */
export async function POST(request: Request): Promise<Response> {
  const payload = await openStore('/buy')
  if (!payload) return answer({ error: 'server-error' }, 500)
  const input = buyRequest.safeParse(await request.json().catch(() => null))
  if (!input.success) {
    payload.logger.warn('A request to buy was refused, because it was not variants and quantities.')
    return answer({ error: 'bad-request' }, 400)
  }
  try {
    const sale = await startSale(payload, input.data.lines, input.data.fromCart)
    if ('url' in sale) return answer(sale)
    return answer(sale, sale.error === 'sold-out' ? 409 : 502)
  } catch (error) {
    payload.logger.error(`A sale failed before it had an order: ${errorKind(error)}`)
    return answer({ error: 'server-error' }, 500)
  }
}
