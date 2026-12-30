import { spawnSync } from 'node:child_process'
import { NextRequest } from 'next/server'
import { beforeAll, expect, test, vi } from 'vitest'
import { proxy } from '@/proxy'
import { createFirstAdmin } from '@/setup/first-admin'
import { rememberOnceTrue } from '@/setup/gate'
import { api, payload, together } from './helpers'

const login = (email: string) => ({ email, password: 'test-password' })
const admins = async (): Promise<number> => (await payload.count({ collection: 'admins' })).totalDocs
// Goes under Payload, past the rule that keeps the last admin.
const removeAllAdmins = () => payload.db.deleteMany({ collection: 'admins', where: {} })
const visit = (path: string, method = 'GET') => proxy(new NextRequest(`http://localhost:3000${path}`, { method }))
const paths = ['/', '/products/blue-print', '/thanks', '/robots.txt', '/sitemap.xml', '/buy', '/cancel?code=x', '/stripe-webhook', '/admin', '/admin/create-first-user', '/api/products', '/api/admins/init', '/api/admins/first-register', '/_next/static/x.js']
const firstRegister = () => api('POST', 'admins/first-register', login('web@example.com'))

beforeAll(async () => { await removeAllAdmins() })

test('every address is closed before the first admin', async () => {
  for (const path of paths) {
    for (const method of ['GET', 'POST', 'HEAD', 'OPTIONS', 'DELETE']) {
      const response = await visit(path, method)
      expect([path, method, response.status]).toEqual([path, method, 503])
      expect(response.headers.get('retry-after')).toBeTruthy()
      expect(response.headers.get('cache-control')).toBe('no-store')
    }
  }
  const page = await (await visit('/')).text()
  expect(page).toContain('This store isn’t set up yet')
  expect(page).not.toMatch(/payload|next|admin|npm|database/i)
})
test('the health check answers before the first admin, and opens nothing else', async () => {
  const health = await visit('/healthz')
  expect([health.status, await health.text(), health.headers.get('cache-control')]).toEqual([200, 'ok', 'no-store'])
  expect(health.headers.get('x-middleware-next')).toBeNull()
  for (const path of ['/healthz2', '/healthz/admin', '/api/healthz', '/HEALTHZ']) expect([path, (await visit(path)).status]).toEqual([path, 503])
})
test('nobody can make the first admin over the web', async () => {
  expect((await firstRegister()).status).toBe(403)
  expect((await api('POST', 'admins', login('web@example.com'))).status).toBe(403)
  expect(await admins()).toBe(0)
})
test('admin:create takes the password twice, and creates nothing when the two differ', async () => {
  const run = (...lines: string[]) => spawnSync('npx', ['payload', 'run', 'src/admin-create.ts'], { input: lines.map((line) => `${line}\n`).join(''), encoding: 'utf8' })
  for (const again of [['not-the-same-one'], []]) {
    const refused = run('typo@example.com', 'first-password-1', ...again)
    expect([refused.status, await admins()]).toEqual([1, 0])
    expect(refused.stderr + refused.stdout).toContain('differ')
    expect(refused.stderr + refused.stdout).not.toMatch(/first-password|not-the-same/)
  }
  const made = run('typed@example.com', 'first-password-1', 'first-password-1')
  expect([made.status, await admins()]).toEqual([0, 1])
  expect(made.stdout).toContain('Password again (not shown)')
  expect(made.stderr + made.stdout).not.toContain('first-password')
  await removeAllAdmins()
}, 60_000)
test('two first admins at the same moment make one', async () => {
  const made = await together(2, (i) => createFirstAdmin(payload, login(`first${i}@example.com`)))
  expect(made.sort()).toEqual([false, true])
  expect(await admins()).toBe(1)
})
test('the same running site opens, and the first-register screen and address stay closed', async () => {
  const home = await visit('/')
  expect(home.status).toBe(200)
  expect(home.headers.get('x-middleware-next')).toBe('1')
  expect((await visit('/admin/create-first-user')).status).toBe(404)
  expect((await firstRegister()).status).toBe(403)
  await removeAllAdmins()
  expect((await firstRegister()).status).toBe(403)
  expect(await admins()).toBe(0)
})
test('a failing check keeps the site closed, and a success is remembered', async () => {
  const log = vi.spyOn(console, 'error').mockImplementation(() => {})
  const check = vi.fn<() => Promise<boolean>>().mockRejectedValueOnce(new Error('database down')).mockResolvedValueOnce(false).mockResolvedValueOnce(true).mockRejectedValue(new Error('database down'))
  const isSetUp = rememberOnceTrue(check)
  expect([await isSetUp(), await isSetUp(), await isSetUp(), await isSetUp()]).toEqual([false, false, true, true])
  expect(check).toHaveBeenCalledTimes(3)
  expect(log).toHaveBeenCalledTimes(1)
  log.mockRestore()
})
