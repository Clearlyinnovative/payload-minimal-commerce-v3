// Where photos are kept: this computer's disk, or a storage bucket when S3_BUCKET is set.
import { getPayload, handleEndpoints, type SanitizedConfig } from 'payload'
import { afterEach, expect, test, vi } from 'vitest'
import { parseEnv } from '@/env'
import { testEnv } from './env'

const bucket = { S3_BUCKET: 'photos', AWS_ENDPOINT_URL_S3: 'https://storage.example.com', AWS_REGION: 'auto', AWS_ACCESS_KEY_ID: 'test-key-id', AWS_SECRET_ACCESS_KEY: 'test-secret-key' }
const types = ['image/png', 'image/jpeg', 'image/webp']
afterEach(() => { vi.unstubAllEnvs(); vi.resetModules() })

async function load(settings: Record<string, string>): Promise<SanitizedConfig> {
  vi.resetModules()
  for (const name of Object.keys(bucket)) vi.stubEnv(name, settings[name])
  return (await import('@/payload.config')).default
}
const uploadOf = (config: SanitizedConfig) => config.collections.find(({ slug }) => slug === 'media')?.upload

test('photos stay on the disk without a bucket', async () => {
  const upload = uploadOf(await load({}))
  expect(upload).toMatchObject({ mimeTypes: types })
  expect(upload).not.toHaveProperty('disableLocalStorage', true)
})
test('photos go to the bucket when one is set, an admin gets an address to upload to, and a stranger does not', async () => {
  const config = await load(bucket)
  expect(uploadOf(config)).toMatchObject({ disableLocalStorage: true, mimeTypes: types })
  const payload = await getPayload({ config })
  try {
    // The storage package keeps fields of its own on each photo, so the tables must have them.
    expect((await payload.find({ collection: 'media', limit: 1 })).docs).toBeInstanceOf(Array)
    const login = { email: `photos-${Date.now()}@example.com`, password: 'test-password' }
    await payload.create({ collection: 'admins', data: login })
    const { token } = await payload.login({ collection: 'admins', data: login })
    const ask = (filename: string, mimeType: string, authorization?: string) => handleEndpoints({ config, request: new Request('http://localhost:3000/api/storage-s3-generate-signed-url', {
      method: 'POST', headers: { 'content-type': 'application/json', ...(authorization && { authorization }) }, body: JSON.stringify({ collectionSlug: 'media', filename, filesize: 10, mimeType }),
    }) })
    const stranger = await ask('x.png', 'image/png')
    expect(stranger.status).toBe(403)
    expect(await stranger.text()).not.toContain('storage.example.com')
    const admin = await ask('x.png', 'image/png', `JWT ${token}`)
    expect(admin.status).toBe(200)
    // A folder of its own for each upload, so none can replace another photo.
    expect(await admin.text()).toMatch(/https:\/\/storage\.example\.com\/photos\/[0-9a-f-]{36}\/x\.png\?/)
    expect((await ask('x.svg', 'image/svg+xml', `JWT ${token}`)).status).toBeGreaterThanOrEqual(400)
  } finally { await payload.destroy() }
})
test('a bucket with a missing or wrong setting stops the store, without showing a value', () => {
  const problem = (extra: Record<string, string>): string => {
    try { parseEnv({ ...testEnv, ...extra }) } catch (error) { return String(error) }
    return ''
  }
  for (const name of ['AWS_REGION', 'AWS_ACCESS_KEY_ID', 'AWS_SECRET_ACCESS_KEY']) {
    const message = problem({ ...bucket, [name]: '' })
    expect(message).toContain(name)
    expect(message).not.toContain('test-secret-key')
  }
  expect(problem({ ...bucket, AWS_ENDPOINT_URL_S3: 'storage.example.com' })).toContain('AWS_ENDPOINT_URL_S3')
  expect(problem({ CRON_SECRET: 'short' })).toContain('CRON_SECRET')
  // Amazon's own S3 needs no address, and without a bucket the other settings don't matter.
  expect(problem({ ...bucket, AWS_ENDPOINT_URL_S3: '' })).toBe('')
  expect(problem({ AWS_REGION: 'us-east-1', S3_BUCKET: '', CRON_SECRET: '' })).toBe('')
})
