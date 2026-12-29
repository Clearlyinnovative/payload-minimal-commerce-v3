// Next runs this before every request, so it is the one place that keeps the whole store closed until the first admin exists.
// It has no `matcher` on purpose: a path left out of a matcher would be open. It doesn't run for tests or scripts that call code directly.
// Next redirects a trailing or doubled slash before this runs. The redirect tells a visitor nothing, and leads back here.
import config from '@payload-config'
import { NextResponse, type NextRequest } from 'next/server'
import { getPayload } from 'payload'
import { env } from './env'
import { closedResponse, rememberOnceTrue, securityHeaders } from './setup/gate'
import { hasAdmin } from './setup/first-admin'

const isSetUp = rememberOnceTrue(async () => hasAdmin(await getPayload({ config })))
const headers = securityHeaders(env.SITE_URL)

/** Answers 503 while there is no admin, or when that can't be checked. Otherwise lets the request through and adds the security headers. */
export async function proxy(request: NextRequest): Promise<Response> {
  if (!(await isSetUp())) return closedResponse(headers)
  // Payload shows this screen whenever it finds no admin, so it is hidden in case every admin is removed while the site runs.
  // This only hides it, and an address written in another way gets past. What refuses a first admin over the web is the hook in admins.ts.
  if (request.nextUrl.pathname.toLowerCase().startsWith('/admin/create-first-user')) return new Response('Not found', { status: 404, headers })
  return NextResponse.next({ headers })
}
