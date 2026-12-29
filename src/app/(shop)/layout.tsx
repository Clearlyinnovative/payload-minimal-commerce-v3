// The frame of every shop page. The store's admin has its own.
import type { Metadata } from 'next'
import Link from 'next/link'
import type { ReactNode } from 'react'
import { env } from '@/env'
import { CartLink } from './cart-link'
import './shop.css'

/** The title and description of a page that sets none of its own. */
export const metadata: Metadata = {
  title: { default: 'Minimal Commerce', template: '%s | Minimal Commerce' },
  description: 'Art prints in small numbers. A small, safe store built with Payload and Next.js.',
  // Nothing is really for sale in the demo.
  robots: env.DEMO_MODE ? { index: false } : undefined,
}

// The template's credit. Delete this component to remove it.
function Credit() {
  return (
    <footer className="wrap footer">
      Built by <a href="https://clearlyinnovative.com">Clearly Innovative</a>
    </footer>
  )
}

/** Wraps a shop page in the header, main area and footer. */
export default function ShopLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>
        <a className="skip" href="#main">
          Skip to content
        </a>
        <header className="wrap header">
          <Link href="/">Minimal Commerce</Link>
          <CartLink />
        </header>
        <main id="main" className="wrap">
          {children}
        </main>
        <Credit />
      </body>
    </html>
  )
}
