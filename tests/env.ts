import { existsSync } from 'node:fs'

if (existsSync('.env')) process.loadEnvFile('.env')
const database = process.env['TEST_DATABASE_URL'] ?? 'postgres://postgres:postgres@localhost:5432/minimal_commerce_test'
if (!new URL(database).pathname.endsWith('_test')) throw new Error('The name of the test database must end in _test, because the tests wipe it')

/** Settings for the tests. They never use your real keys or your real database. */
export const testEnv = {
  DATABASE_URL: database, PAYLOAD_SECRET: 'test-secret-'.repeat(4), SITE_URL: 'http://localhost:3000', STRIPE_SECRET_KEY: 'sk_test_fake', STRIPE_WEBHOOK_SECRET: 'whsec_test',
  CURRENCY: 'usd', SHIPPING_COUNTRIES: 'US,CA', DEMO_MODE: 'false', CRON_SECRET: 'test-cron-secret-1234',
}
