// The settings from .env, checked once. A wrong one stops the app at build and at start, not on a shopper's first visit.
import { z } from 'zod'

const text = (pattern: RegExp, hint: string) => z.string({ error: hint }).regex(pattern, hint)
/** A setting that may be missing. An empty line in .env counts as missing. */
const optional = <T extends z.ZodType>(setting: T) => z.preprocess((value) => value || undefined, setting.optional())
const address = (protocol: RegExp, hint: string) => z.url({ protocol, error: hint })

// The most is Stripe's 24 hours, less a minute for clocks that differ.
const checkoutHint = 'a whole number of minutes from 5 to 1439'

// Stripe takes isk and ugx only in whole hundreds. The others have three decimals, and this store counts none or two.
const unsupported = ['isk', 'ugx', 'bhd', 'jod', 'kwd', 'omr', 'tnd']

const isLive = (key: string): boolean => /^(sk|rk)_live_/.test(key)

const settings = z
  .object({
    /** The store's Postgres database. */
    DATABASE_URL: address(/^postgres(ql)?$/, 'a postgres:// address'),
    /** Signs admin logins. */
    PAYLOAD_SECRET: z.string({ error: 'at least 32 random characters' }).min(32, 'at least 32 random characters'),
    /** The shop's public address. Redirects, the sitemap and product data are built from it, never from a request. */
    SITE_URL: address(/^https?$/, 'an http:// or https:// address').refine((url) => URL.parse(url)?.origin === url, 'only the start of the address, in small letters, such as https://shop.example.com, with no slash or path after it'),
    /** Server only. */
    STRIPE_SECRET_KEY: text(/^(sk|rk)_/, 'a Stripe key that starts with sk_ or rk_'),
    /** Proves that a message comes from Stripe. */
    STRIPE_WEBHOOK_SECRET: text(/^whsec_/, 'a Stripe signing secret that starts with whsec_'),
    /** The one currency of the store. Every stored amount is a whole number of its smallest unit (cents for usd). A code that Stripe doesn't know passes here and fails at checkout. */
    CURRENCY: text(/^[a-z]{3}$/, 'a currency code of three lowercase letters, such as usd').refine((code) => !unsupported.includes(code), `not one of ${unsupported.join(', ')}, which this store can't price`),
    /** Where Stripe's page ships to. Only the form is checked: a country Stripe doesn't know fails at checkout. */
    SHIPPING_COUNTRIES: text(/^\s*[A-Z]{2}(\s*,\s*[A-Z]{2})*\s*$/, 'two-letter country codes with commas, such as US,CA').transform((list) => list.split(',').map((code) => code.trim())),
    /**
     * Minutes before `npm run orders:check` may end an unpaid checkout. Without it on a schedule, stock is held until
     * Stripe's page ends, after 31 minutes or more.
     */
    CHECKOUT_MINUTES: text(/^\d+$/, checkoutHint).transform(Number).pipe(z.number().min(5, checkoutHint).max(1439, checkoutHint)).default(10),
    /** Opens `/orders-check` to a host's scheduler. Without it, that address refuses everyone. */
    CRON_SECRET: optional(text(/^[A-Za-z0-9_-]{16,}$/, '16 or more letters, digits, - or _')),
    /** The bucket that keeps the photos. Without it, they are saved in ./media, and the four settings below are not used. */
    S3_BUCKET: optional(z.string()),
    /** The storage service's address. Not needed for Amazon's own S3. The names are the ones these services and hosts use themselves. */
    AWS_ENDPOINT_URL_S3: optional(address(/^https?$/, "the https:// address of the storage service")),
    AWS_REGION: optional(z.string()),
    AWS_ACCESS_KEY_ID: optional(z.string()),
    AWS_SECRET_ACCESS_KEY: optional(z.string()),
    /** True on the public demo only: the reset may delete orders, and shop pages ask not to be indexed. */
    DEMO_MODE: z.enum(['true', 'false'], { error: 'true or false' }).transform((value) => value === 'true'),
  })
  .refine((s) => !(s.DEMO_MODE && isLive(s.STRIPE_SECRET_KEY)), { path: ['DEMO_MODE'], message: 'cannot be true with a live Stripe key' })
  .superRefine((s, context) => {
    if (!s.S3_BUCKET) return
    for (const name of ['AWS_REGION', 'AWS_ACCESS_KEY_ID', 'AWS_SECRET_ACCESS_KEY'] as const) {
      if (!s[name]) context.addIssue({ code: 'custom', path: [name], message: 'needed because S3_BUCKET is set' })
    }
  })
  // Whoever knows this secret can sign a message that marks an order as paid, and the one in .env.example is public.
  .refine((s) => !isLive(s.STRIPE_SECRET_KEY) || /^whsec_[A-Za-z0-9+/=]{24,}$/.test(s.STRIPE_WEBHOOK_SECRET), { path: ['STRIPE_WEBHOOK_SECRET'], message: "with a live Stripe key, the whole signing secret of your live site's webhook" })

/** Checks the settings. Takes the raw values and returns them converted. Throws an error that names each wrong setting and never shows a value. */
export function parseEnv(source: Record<string, string | undefined>): z.infer<typeof settings> {
  const result = settings.safeParse(source)
  if (result.success) return result.data
  const problems = result.error.issues.map((issue) => `  ${issue.path.join('.')}: ${issue.message}`)
  throw new Error(`Missing or wrong settings. Check .env against .env.example:\n${problems.join('\n')}`)
}

/** The checked settings. Importing this file stops the app when one is missing or wrong. */
export const env = parseEnv(process.env)
