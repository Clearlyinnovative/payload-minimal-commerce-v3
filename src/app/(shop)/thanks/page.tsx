// Where Stripe sends a shopper after paying. Only Stripe can say that an order is paid, so this page never does.
import type { Metadata } from 'next'
import Link from 'next/link'
import { forgetScript } from '../products/checkout'

/** The page's title in the browser tab. */
export const metadata: Metadata = { title: 'Thank you' }

/** Thanks the shopper and says the payment is being confirmed. The script drops the finished checkout's return code. */
export default function ThanksPage() {
  return (
    <>
      <script dangerouslySetInnerHTML={{ __html: forgetScript }} />
      <h1>Thank you</h1>
      <p>Your payment is being confirmed. This can take a moment.</p>
      <p>
        <Link href="/">← Back to all prints</Link>
      </p>
    </>
  )
}
