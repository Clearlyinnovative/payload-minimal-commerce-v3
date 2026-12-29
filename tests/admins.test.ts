import { randomUUID } from 'node:crypto'
import { sql } from '@payloadcms/db-postgres'
import { defaultLoggerOptions } from 'payload'
import { expect, test, vi } from 'vitest'
import { cutValues, hideEmails } from '../src/setup/logging'
import { adminHeader, api, makeProduct, payload, together } from './helpers'

const address = () => `${randomUUID()}@example.com`
const make = (password = 'x'.repeat(12)) => payload.create({ collection: 'admins', data: { email: address(), password } })
const count = async (): Promise<number> => (await payload.count({ collection: 'admins' })).totalDocs
/** Leaves exactly this many admins. Goes under Payload, past the rule that keeps the last one. */
async function onlyAdmins(howMany: number) {
  await payload.db.deleteMany({ collection: 'admins', where: {} })
  return together(howMany, () => make())
}

test('the last admin cannot be deleted', async () => {
  const [only] = await onlyAdmins(1)
  await expect(payload.delete({ collection: 'admins', id: only!.id })).rejects.toThrow('last admin')
  await payload.delete({ collection: 'admins', where: {} })
  expect(await count()).toBe(1)
})
test('deleting many at once still leaves one', async () => {
  for (let round = 0; round < 5; round++) {
    await onlyAdmins(3)
    await payload.delete({ collection: 'admins', where: {} })
    expect(await count()).toBeGreaterThanOrEqual(1)
    const [a, b] = await onlyAdmins(2)
    await Promise.allSettled([a, b].map((one) => payload.delete({ collection: 'admins', id: one!.id })))
    expect(await count()).toBe(1)
  }
  await onlyAdmins(3)
  const header = await adminHeader()
  const [first] = (await payload.find({ collection: 'admins', limit: 1 })).docs
  expect((await api('DELETE', `admins/${first!.id}`, undefined, header)).status).toBe(200)
})
test('passwords need 12 characters on create, change and reset', async () => {
  const header = await adminHeader()
  const short = 'x'.repeat(11)
  await expect(make(short)).rejects.toThrow()
  expect((await api('POST', 'admins', { email: address(), password: short }, header)).status).toBe(400)
  const admin = await make()
  expect((await api('PATCH', `admins/${admin.id}`, { password: short }, header)).status).toBe(400)
  await expect(payload.update({ collection: 'admins', id: admin.id, data: { password: short } })).rejects.toThrow()
  const token = await payload.forgotPassword({ collection: 'admins', data: { email: admin.email }, disableEmail: true })
  await expect(payload.resetPassword({ collection: 'admins', data: { token, password: short }, overrideAccess: true })).rejects.toThrow()
  await payload.resetPassword({ collection: 'admins', data: { token, password: 'y'.repeat(12) }, overrideAccess: true })
  await payload.update({ collection: 'admins', id: admin.id, data: { password: 'z'.repeat(12) } })
})
/** Runs a job and returns everything Payload's logger wrote meanwhile. */
async function logOf(job: () => Promise<unknown>): Promise<string> {
  const write = vi.spyOn(defaultLoggerOptions, 'write')
  await job()
  const text = write.mock.calls.map(([line]) => String(line)).join('')
  write.mockRestore()
  return text
}
test('forgot password without an email service logs no address', async () => {
  const { email } = await make()
  const text = await logOf(() => api('POST', 'admins/forgot-password', { email }))
  expect(text).toContain('Email attempted')
  expect(text).not.toContain(email)
})
test('a failing database query logs no address', async () => {
  const { email } = await make()
  const rename = (from: string, to: string) => payload.db.drizzle.execute(sql.raw(`ALTER TABLE ${from} RENAME TO ${to}`))
  await rename('admins_sessions', 'admins_sessions_off')
  try {
    const text = await logOf(async () => expect((await api('POST', 'admins/login', { email, password: 'x'.repeat(12) })).status).toBe(500))
    expect(text).toContain('Failed query')
    expect(text).toContain('params: [cut]')
    expect(text).not.toContain(email)
  } finally {
    await rename('admins_sessions_off', 'admins_sessions')
  }
})

/** Every text value that the failed query was sent with, long enough to be searched for. */
const valuesOf = (error: unknown): string[] => (error as { params: unknown[] }).params.filter((value): value is string => typeof value === 'string' && value.length >= 8)
const failureOf = async (job: () => Promise<unknown>): Promise<Error> => job().then(() => { throw new Error('The query should have failed') }, (error: Error) => error)
/** Logs one error every way code might. */
const logEveryWay = (error: Error) =>
  logOf(async () => {
    const { logger } = payload
    logger.error({ err: error })
    logger.error(error)
    logger.error({ msg: 'under another name', error })
    logger.error({ err: new Error('wrapped', { cause: error }) })
    logger.error({ err: new AggregateError([error], 'several') })
    logger.error(`in a sentence: ${error.message}`)
    logger.error({ msg: 'as text', reason: String(error) }, 'and as an argument: %s', error.stack)
  })
/** Makes every write to a table fail while the job runs, the way a real broken constraint does. */
async function whileWritesFail<T>(table: string, job: () => Promise<T>): Promise<T> {
  await payload.db.drizzle.execute(sql.raw(`ALTER TABLE ${table} ADD CONSTRAINT zz_fail CHECK (false) NOT VALID`))
  try {
    return await job()
  } finally {
    await payload.db.drizzle.execute(sql.raw(`ALTER TABLE ${table} DROP CONSTRAINT zz_fail`))
  }
}
function expectNoValues(text: string, values: string[]) {
  expect(values.filter((value) => text.includes(value))).toEqual([])
  expect(text).not.toMatch(/"params":|"detail":|Failing row/)
}

test('a failed write to admins logs the query, class, code and stack, but no value', async () => {
  const data = { email: address(), password: 'a-password-nobody-sees' }
  const error = await whileWritesFail('admins', () => failureOf(() => payload.create({ collection: 'admins', data })))
  const values = [data.email, data.password, ...valuesOf(error)]
  expect(values.some((value) => value.startsWith('pbkdf2'))).toBe(true)
  const text = await logEveryWay(error)
  expectNoValues(text, values)
  for (const kept of ['Failed query: insert into \\"admins\\"', '"type":"DrizzleQueryError"', '"code":"23514"', '\\n    at ', 'violates check constraint']) expect(text).toContain(kept)
  // Also in the line Payload's own routes write, where the database's code would otherwise be left out with the cause.
  expect(await logOf(async () => payload.logger.error({ err: error }))).toContain('"code":"23514"')
  // The error itself is left as it was, for the code that handles it.
  expect(error.message).toContain(data.email)
})
test('a failed reset or forgot-password logs no token, hash or address', async () => {
  const admin = await make()
  const token = await payload.forgotPassword({ collection: 'admins', data: { email: admin.email }, disableEmail: true })
  const stored = (await payload.db.findOne({ collection: 'admins', where: { id: { equals: admin.id } } })) as unknown as { hash: string; salt: string }
  const secrets = [admin.email, String(token), stored.hash, stored.salt]
  const forgot = await whileWritesFail('admins', () => logOf(() => api('POST', 'admins/forgot-password', { email: admin.email })))
  expect(forgot).toContain('Failed query: update')
  expectNoValues(forgot, secrets)
  const rename = (from: string, to: string) => payload.db.drizzle.execute(sql.raw(`ALTER TABLE ${from} RENAME TO ${to}`))
  await rename('admins_sessions', 'admins_sessions_off')
  try {
    const reset = await logOf(() => api('POST', 'admins/reset-password', { token, password: 'a-new-password-1' }))
    expect(reset).toContain('Failed query: select')
    expectNoValues(reset, [...secrets, 'a-new-password-1'])
  } finally {
    await rename('admins_sessions_off', 'admins_sessions')
  }
})
test('a failed write to orders logs no address, name, email or return code', async () => {
  const { variant, sku } = await makeProduct(1)
  const line = { variant: variant.id, sku, title: 'Print', variantName: 'Default', unitPrice: 2500, quantity: 1 }
  const returnCode = randomUUID().repeat(2)
  // A newline and a fake stack line inside a value must not let the rest through.
  const shipping = { name: 'Quentin Shopper', line1: '17 Hidden Lane\n    at fake (x.js:1:1)', city: 'Nowhereville', postalCode: 'ZZ9 9ZZ', country: 'US' }
  const data = { orderNumber: `MC-${randomUUID().slice(0, 8).toUpperCase()}`, lines: [line], total: 2500, status: 'pending' as const, email: address(), returnCode, shipping }
  const error = await whileWritesFail('orders', () => failureOf(() => payload.create({ collection: 'orders', data })))
  const text = await logEveryWay(error)
  expectNoValues(text, [data.email, returnCode, 'Quentin', 'Hidden Lane', 'at fake', 'Nowhereville', 'ZZ9 9ZZ', ...valuesOf(error)])
  expect(text).toContain('Failed query: insert into \\"orders\\"')
})
test('a database message that quotes the bad value is cut too', async () => {
  const returnCode = randomUUID()
  const error = await failureOf(() => payload.db.drizzle.execute(sql`SELECT ${returnCode}::integer`))
  const text = await logEveryWay(error)
  expectNoValues(text, [returnCode])
  for (const kept of ['"code":"22P02"', 'invalid input syntax for type integer']) expect(text).toContain(kept)
})
test('a very long line cannot hold up the store while it is cleaned', () => {
  const long = [`The following path cannot be queried: ${'a'.repeat(50_000)}`, 'Failed query: '.repeat(20_000), `${'a@'.repeat(25_000)}`, `x@${'a.'.repeat(25_000)}`]
  const start = performance.now()
  for (const line of long) hideEmails(String(cutValues(line)))
  expect(performance.now() - start).toBeLessThan(500)
  expect(hideEmails(`${'a'.repeat(300)}@example.com 'bo@example.com' a@b node_modules/@payloadcms/ui`)).toBe("[email] '[email]' a@b node_modules/@payloadcms/ui")
})
test('a short password at login is simply wrong', async () => {
  const admin = await make()
  expect((await api('POST', 'admins/login', { email: admin.email, password: 'short' })).status).toBe(401)
})
