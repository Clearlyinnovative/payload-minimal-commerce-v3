import { execFileSync } from 'node:child_process'
import config from '@payload-config'
import { NextRequest } from 'next/server'
import { afterEach, expect, test, vi } from 'vitest'
import { proxy } from '@/proxy'
import { securityHeaders } from '@/setup/gate'
import { hideEmails } from '@/setup/logging'

afterEach(() => {
  vi.unstubAllEnvs()
  vi.resetModules()
})

test('every answer of the gate carries the security headers, and HSTS only on https', async () => {
  const { headers } = await proxy(new NextRequest('http://localhost:3000/'))
  expect(headers.get('x-content-type-options')).toBe('nosniff')
  expect(headers.get('content-security-policy')).toBe("frame-ancestors 'none'")
  expect(headers.get('referrer-policy')).toBe('strict-origin-when-cross-origin')
  expect(headers.get('strict-transport-security')).toBeNull()
  expect(securityHeaders('https://shop.example')['Strict-Transport-Security']).toMatch(/^max-age=\d+$/)
})
test('the admin is tied to SITE_URL, with a Secure cookie only on https', async () => {
  const read = async () => {
    const { serverURL, csrf, collections } = await (await import('@payload-config')).default
    return { serverURL, csrf, secure: collections.find((c) => c.slug === 'admins')?.auth.cookies.secure }
  }
  const local = await config
  expect(local.serverURL).toBe('http://localhost:3000')
  expect(await read()).toEqual({ serverURL: 'http://localhost:3000', csrf: ['http://localhost:3000'], secure: false })
  vi.stubEnv('SITE_URL', 'https://shop.example')
  vi.resetModules()
  expect(await read()).toEqual({ serverURL: 'https://shop.example', csrf: ['https://shop.example'], secure: true })
})
test('Next does not say what it runs on, and keeps large photo uploads whole', async () => {
  const next = (await import('../next.config')).default
  expect(next.poweredByHeader).toBe(false)
  expect((await next.headers?.())?.flatMap((rule) => rule.headers.map((header) => header.key))).not.toContain('X-Powered-By')
  expect(next.experimental?.proxyClientMaxBodySize).toBe('20mb')
})
test('git ignores every .env file but the example', () => {
  const ignored = (file: string): boolean => {
    try {
      execFileSync('git', ['check-ignore', '--no-index', '-q', file])
      return true
    } catch {
      return false
    }
  }
  for (const file of ['.env', '.env.local', '.env.production', '.env.staging.local']) expect([file, ignored(file)]).toEqual([file, true])
  expect(ignored('.env.example')).toBe(false)
})
test('addresses are cut out of a log line, and package paths are left alone', () => {
  const line = JSON.stringify({ msg: "To: 'a.b+c@shop.co.uk'", params: 'x\nO’Hara@exämple.de,1', stack: '/node_modules/@payloadcms/db-postgres/index.js next@16.5.3' })
  const cut = hideEmails(line)
  expect(cut).not.toMatch(/shop\.co|Hara|exämple/)
  expect(cut).toContain('/node_modules/@payloadcms/db-postgres/index.js next@16.5.3')
  expect(() => JSON.parse(cut)).not.toThrow()
})
