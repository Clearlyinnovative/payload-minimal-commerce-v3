// The parts of the "closed until the first admin exists" gate that src/proxy.ts puts together.
// What must stay true: the gate opens only on a clear "yes, an admin exists". Anything else, an error included, keeps it closed.

import { cutValues } from './logging'

/**
 * Wraps the "is there an admin?" check. A true answer is kept for as long as this process runs, so shoppers don't pay for a query each time.
 * A false answer is asked again next time, so the site opens without a restart. If the check throws, this logs it and answers false.
 * The catch: if every admin is removed by hand in the database, a running server stays open until it restarts.
 */
export function rememberOnceTrue(check: () => Promise<boolean>): () => Promise<boolean> {
  let remembered = false
  return async () => {
    if (remembered) return true
    try {
      remembered = await check()
    } catch (error) {
      // `console` doesn't go through the logger's filter, so the values are cut here.
      console.error('The store stays closed, because it could not check for an admin:', cutValues(error instanceof Error ? error.message : error))
    }
    return remembered
  }
}

// It says nothing about the software, the settings or how to set the store up, because anyone can read it. It loads no other file.
const page = '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Not set up</title></head><body><p>This store isn’t set up yet.</p></body></html>'

/** The answer to every request while the store is closed. It is a 503 so that Stripe sends its message again later, and search engines don't keep the page. */
export function closedResponse(headers: Record<string, string>): Response {
  return new Response(page, { status: 503, headers: { ...headers, 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'Retry-After': '60' } })
}

/** The headers every answer carries. Takes SITE_URL: browsers are told to insist on HTTPS only when the store has it, or local use would break. */
export function securityHeaders(siteUrl: string): Record<string, string> {
  return {
    'X-Content-Type-Options': 'nosniff',
    // Only stops other sites from framing the pages. A fuller policy would break the Payload admin's scripts and styles.
    'Content-Security-Policy': "frame-ancestors 'none'",
    'Referrer-Policy': 'strict-origin-when-cross-origin',
    ...(siteUrl.startsWith('https:') && { 'Strict-Transport-Security': 'max-age=31536000' }),
  }
}
