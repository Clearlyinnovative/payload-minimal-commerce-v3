// Shown for an address that has no product a shopper may see.
import Link from 'next/link'

/** The shop's 404 page, with a way back to the list. */
export default function NotFound() {
  return (
    <>
      <h1>Page not found</h1>
      <p>This print does not exist, or is not for sale any more.</p>
      <p>
        <Link href="/">See all prints</Link>
      </p>
    </>
  )
}
