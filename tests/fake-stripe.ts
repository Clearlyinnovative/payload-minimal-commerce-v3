import { createServer, type Server } from 'node:http'
import Stripe from 'stripe'

type Session = { status: 'open' | 'complete' | 'expired'; params: Record<string, string> }
/** A small stand-in for Stripe. It keeps Stripe's two promises: a session ends once, and only an open one can be ended. */
export const fakeStripe = { down: false, sessions: new Map<string, Session>() }
const removed = /^payment_method_types/ // Stripe answers 400 to this since API version 2026-09-30
let server: Server | undefined
let count = 0

export const startFakeStripe = (): Promise<void> => new Promise((ready) => {
  server = createServer((request, response) => {
    let text = ''
    request.on('data', (chunk) => (text += chunk)).on('end', () => {
      const send = (code: number, body: object): void => { response.writeHead(code, { 'content-type': 'application/json' }).end(JSON.stringify(body)) }
      const refuse = (message: string): void => send(400, { error: { type: 'invalid_request_error', message } })
      if (fakeStripe.down) return send(500, { error: { type: 'api_error', message: 'Stripe is down' } })
      const ending = /\/sessions\/(\w+)\/expire$/.exec(request.url ?? '')?.[1]
      if (ending) {
        const session = fakeStripe.sessions.get(ending)
        if (session?.status !== 'open') return refuse('This session is not open')
        session.status = 'expired'
        return send(200, { id: ending, object: 'checkout.session', status: 'expired' })
      }
      const params = Object.fromEntries(new URLSearchParams(text))
      const unknown = Object.keys(params).find((name) => removed.test(name))
      if (unknown) return refuse(`Received unknown parameter: ${unknown}`)
      const id = `cs_test_${Date.now()}_${++count}`
      fakeStripe.sessions.set(id, { status: 'open', params })
      send(200, { id, object: 'checkout.session', status: 'open', url: `https://checkout.stripe.test/${id}` })
    })
  }).listen(41242, '127.0.0.1', ready)
})
export const stopFakeStripe = (): void => { server?.close() }

/** The shopper presses Pay. False if the session has already ended. */
export function pay(id: string): boolean {
  const session = fakeStripe.sessions.get(id)
  if (session?.status !== 'open') return false
  session.status = 'complete'
  return true
}

const signer = new Stripe('sk_test_fake')
/** Builds a Stripe message signed with the test secret. */
export function signedMessage(type: string, id: string, extra: object = {}, secret = 'whsec_test'): Request {
  const address = { line1: '1 Main St', line2: null, city: 'Washington', state: 'DC', postal_code: '20001', country: 'US' }
  const object = { id, object: 'checkout.session', payment_status: 'paid', amount_total: 2500, customer_details: { email: 'buyer@example.com' }, collected_information: { shipping_details: { name: 'Sam Buyer', address } }, ...extra }
  const payload = JSON.stringify({ id: `evt_${Math.random()}`, object: 'event', type, data: { object } })
  return new Request('http://localhost:3000/stripe-webhook', { method: 'POST', body: payload, headers: { 'stripe-signature': signer.webhooks.generateTestHeaderString({ payload, secret }) } })
}
