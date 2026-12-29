'use client'
// The header's link to the cart. The header is on every shop page, so this is also where a shopper who comes back from
// Stripe is noticed, wherever they land.
import Link from 'next/link'
import { usePathname, useRouter } from 'next/navigation'
import { useEffect } from 'react'
import { useCart } from './cart/use-cart'
import { endLeftCheckout, takeOutBought } from './products/checkout'

/**
 * "Cart", with the number of pieces in it. On the thanks page it also takes what was bought out of the cart. On any
 * other page it ends the checkout this tab left without paying, and then has the page read the stock again.
 */
export function CartLink() {
  const path = usePathname()
  const router = useRouter()
  const pieces = useCart()?.reduce((sum, line) => sum + line.quantity, 0)

  useEffect(() => {
    // Stripe sends a shopper to this page only after they have paid.
    if (path === '/thanks') {
      takeOutBought()
      return
    }
    const comeBack = async () => {
      if (await endLeftCheckout()) router.refresh()
    }
    // The Back button can restore a page exactly as it was left, without loading it again.
    const restored = (event: PageTransitionEvent) => {
      if (event.persisted) void comeBack()
    }
    void comeBack()
    window.addEventListener('pageshow', restored)
    return () => window.removeEventListener('pageshow', restored)
  }, [path, router])

  return (
    <Link href="/cart" aria-label={pieces ? `Cart, ${pieces} ${pieces === 1 ? 'item' : 'items'}` : undefined}>
      Cart{pieces ? ` (${pieces})` : ''}
    </Link>
  )
}
