// The price and stock grid shows each variant's own photo, and a way to add one where there is none.
import { randomUUID } from 'node:crypto'
import { createRequire } from 'node:module'
import type { ReactNode } from 'react'
import { afterAll, afterEach, beforeAll, beforeEach, expect, test, vi } from 'vitest'
import { loadVariants, saveVariant } from '@/admin/variant-api'
import type { Row } from '@/admin/variant-changes'
import { VariantRow } from '@/admin/VariantRow'
import { variants } from '@/store/variants'
import { adminHeader, api, editVariant, makePhoto, makeProduct, payload, variantNamed } from './helpers'

// react-dom ships no types, and the project does not add a package for them.
const { renderToStaticMarkup }: { renderToStaticMarkup: (node: ReactNode) => string } = createRequire(import.meta.url)('react-dom/server')

let admin = ''
let photo = ''
beforeAll(async () => {
  admin = await adminHeader()
  photo = await makePhoto(`${randomUUID()}.png`)
})
afterAll(() => payload.delete({ collection: 'media', id: photo }))

// The grid's requests go to Payload's real REST API, signed in as an admin.
const answers: string[] = []
beforeEach(() => {
  answers.length = 0
  vi.stubGlobal('fetch', async (path: string, init?: { method?: string; body?: string }) => {
    const { status, body } = await api(init?.method === 'PATCH' ? 'PATCH' : 'GET', path.replace('/api/', ''), init?.body && JSON.parse(init.body), admin)
    answers.push(JSON.stringify(body))
    return Response.json(body, { status })
  })
})
afterEach(() => vi.unstubAllGlobals())

const nothing = () => {}
const cells = (variant: Row): string => renderToStaticMarkup(VariantRow({ variant, draft: {}, errors: {}, decimals: 2, onType: nothing, onLeave: nothing, onOpen: nothing }))

async function twoSizes() {
  const { product } = await makeProduct(3, { options: [{ name: 'Size', values: ['A4', 'A3'] }] })
  const pictured = await variantNamed(product.id, 'A4')
  await editVariant(pictured.id, { photo })
  return { product, pictured }
}

test('a variant with its own photo shows it, and one without offers to add it', async () => {
  const { product } = await twoSizes()
  const { url } = await payload.findByID({ collection: 'media', id: photo })
  const rows = await loadVariants('/api', product.id)
  const [a4, a3] = ['A4', 'A3'].map((name) => rows.find((row) => row.name === name))
  if (!url || !a4 || !a3) throw new Error('The test data is incomplete')
  expect(cells(a4)).toContain(`src="${url}"`)
  expect(cells(a4)).toContain('aria-label="Change photo, A4"')
  expect(cells(a4)).not.toContain('Add photo')
  expect(cells(a3)).toContain('Add photo')
  expect(cells(a3)).toContain('aria-label="Add photo, A3"')
  expect(cells(a3)).not.toContain('<img')
})

test('saving a price keeps the photo on the row', async () => {
  const { product, pictured } = await twoSizes()
  const before = (await loadVariants('/api', product.id)).find((row) => row.id === pictured.id)
  const { variant, errors } = await saveVariant('/api', pictured.id, { price: 3100 })
  expect(errors).toBeUndefined()
  expect(variant).toMatchObject({ price: 3100, photo: { url: expect.any(String) } })
  expect(variant?.photo).toEqual(before?.photo)
})

test('asking for photos does not send the whole product along with every row', async () => {
  const { product, pictured } = await twoSizes()
  await loadVariants('/api', product.id)
  await saveVariant('/api', pictured.id, { price: 3200 })
  expect(answers).toHaveLength(2)
  for (const answer of answers) expect(answer).not.toContain(product.slug)
})

test('the panel that Add photo opens starts with the photo', () => {
  expect(variants.fields[0]).toMatchObject({ name: 'photo' })
})
