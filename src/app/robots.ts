// robots.txt.
import type { MetadataRoute } from 'next'
import { env } from '@/env'

/** Keeps search engines out of the admin, and names the sitemap except in the demo. */
export default function robots(): MetadataRoute.Robots {
  const rules = { userAgent: '*', allow: '/', disallow: '/admin' }
  // The demo's pages say "noindex". Search engines must still read them to see that, so nothing else is blocked.
  return env.DEMO_MODE ? { rules } : { rules, sitemap: `${env.SITE_URL}/sitemap.xml` }
}
