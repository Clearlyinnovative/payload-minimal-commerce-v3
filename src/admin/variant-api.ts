// The grid's calls to Payload's REST API, so access rules, checks and hooks apply. The sign-in cookie goes along.
import { z } from 'zod'
import type { Errors, Field, Row } from './variant-changes'

const variant = z.object({
  id: z.string(),
  name: z.string(),
  sku: z.string(),
  price: z.number(),
  totalStock: z.number(),
  left: z.number().nullish(),
  active: z.boolean().nullish(),
  options: z.array(z.object({ name: z.string(), value: z.string() })).nullish(),
  photo: z.object({ url: z.string().nullish() }).nullish(),
})
const list = z.object({ docs: z.array(variant) })
const saved = z.object({ doc: variant })
const fieldErrors = z.array(z.object({ path: z.string(), message: z.string() }))
const failure = z.object({ errors: z.array(z.object({ message: z.string(), data: z.object({ errors: fieldErrors.optional() }).nullish() })).min(1) })
// One level deep, so that a photo comes with its address. The product would come along whole, so it is left out.
const shape = 'depth=1&select[product]=false'
const fields: readonly Field[] = ['sku', 'price', 'totalStock', 'active']

/** All variants of a product, oldest first. Throws when the store cannot be reached or does not answer with them. */
export async function loadVariants(api: string, productId: string): Promise<Row[]> {
  const response = await fetch(`${api}/variants?where[product][equals]=${encodeURIComponent(productId)}&${shape}&pagination=false&sort=createdAt`)
  if (!response.ok) throw new Error(`Loading the variants answered ${response.status}`)
  return list.parse(await response.json()).docs
}

// The sentences for one failed save, taken from Payload's answer.
function reasons(status: number, body: unknown): Errors {
  if (status === 401 || status === 403) return { row: 'You are signed out. Sign in again in another tab, then save.' }
  if (status === 404) return { row: 'This variant was deleted. Reload the page.' }
  const [first] = failure.safeParse(body).data?.errors ?? []
  const errors: Errors = {}
  for (const { path, message } of first?.data?.errors ?? []) {
    const field = fields.find((name) => name === path)
    errors[field ?? 'row'] = message
  }
  return Object.keys(errors).length ? errors : { row: (status < 500 && first?.message) || 'Could not save. Try again.' }
}

/** Saves the changed values of one variant. Never throws: returns the saved variant, or the sentences that say why not. */
export async function saveVariant(api: string, id: string, data: object): Promise<{ variant: Row; errors?: never } | { errors: Errors; variant?: never }> {
  try {
    const response = await fetch(`${api}/variants/${id}?${shape}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) })
    const body: unknown = await response.json().catch(() => undefined)
    if (!response.ok) return { errors: reasons(response.status, body) }
    return { variant: saved.parse(body).doc }
  } catch (error) {
    console.error('Saving a variant failed', error)
    return { errors: { row: 'Could not reach the store, or could not read its answer. Try again.' } }
  }
}
