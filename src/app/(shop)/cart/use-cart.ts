// The cart as a component reads it.
import { useSyncExternalStore } from 'react'
import type { Line } from '@/store/schemas'
import { CHANGED, parseLines, stored } from './storage'

// 'storage' is a change made in another tab, and CHANGED one made in this tab.
function subscribe(changed: () => void): () => void {
  window.addEventListener('storage', changed)
  window.addEventListener(CHANGED, changed)
  return () => {
    window.removeEventListener('storage', changed)
    window.removeEventListener(CHANGED, changed)
  }
}

/**
 * The lines of the cart, for a component, which is drawn again when this tab or another changes them. Undefined on the
 * server and while the page is loading, because only the browser knows the cart.
 */
export function useCart(): Line[] | undefined {
  const text = useSyncExternalStore(subscribe, () => stored() ?? '', () => undefined)
  return text === undefined ? undefined : parseLines(text || null)
}
