import { sql } from '@payloadcms/db-postgres'
import { expect, test, vi } from 'vitest'

// Before the store connects: a database whose own default would make a buyer count stock as it was before the wait for the lock.
vi.hoisted(() => {
  const url = new URL(process.env['DATABASE_URL']!)
  url.searchParams.set('options', '-c default_transaction_isolation=repeatable\\ read')
  process.env['DATABASE_URL'] = url.href
})
const { buy, leftOf, makeProduct, payload, together } = await import('./helpers')

test('the last item is sold once, also when the database has another default isolation level', async () => {
  const { rows } = await payload.db.drizzle.execute(sql`SHOW default_transaction_isolation`)
  expect(rows).toEqual([{ default_transaction_isolation: 'repeatable read' }])
  const { variant } = await makeProduct(1)
  const results = await together(20, () => buy(variant.id))
  expect(results.filter(({ status }) => status === 200)).toHaveLength(1)
  expect(await leftOf(variant.id)).toBe(0)
})
