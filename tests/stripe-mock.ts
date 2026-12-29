import { afterAll, beforeAll, vi } from 'vitest'
import { startFakeStripe, stopFakeStripe } from './fake-stripe'

// Sends the real Stripe library to tests/fake-stripe.ts, so the store's code needs no test switch.
vi.mock('stripe', async (original) => {
  const { default: Stripe } = await original<typeof import('stripe')>()
  class TestStripe extends Stripe {
    constructor(key: string, config?: ConstructorParameters<typeof Stripe>[1]) {
      super(key, { ...config, host: '127.0.0.1', port: 41242, protocol: 'http', maxNetworkRetries: 0 })
    }
  }
  return { default: TestStripe, Stripe: TestStripe }
})
beforeAll(startFakeStripe)
afterAll(stopFakeStripe)
