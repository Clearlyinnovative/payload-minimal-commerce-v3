// Warns before unsaved grid changes are lost. Payload's own warning only knows about the product's form.
import { useEffect } from 'react'

/**
 * While `unsaved` is true, asks before the tab is closed or reloaded, and before a link or the browser's Back button leads
 * to another page. For Back it keeps a second history entry of this page on top, because by the time a page hears of
 * Back, Next.js has already replaced it. Back then only reaches this page's own entry, and there is time to ask.
 * After leaving through a link, that second entry stays, so Back shows this page twice.
 * It does not ask on a jump back over several pages at once, or when code changes the page.
 */
export function useLeaveWarning(unsaved: boolean, question: string): void {
  useEffect(() => {
    if (!unsaved) return
    const address = window.location.href
    const cover = () => window.history.pushState(window.history.state, '', address)
    let leaving = false
    const onUnload = (event: BeforeUnloadEvent) => event.preventDefault()
    const onClick = (event: MouseEvent) => {
      // Already stopped means that Payload is asking about the product itself.
      if (event.defaultPrevented || event.metaKey || event.ctrlKey || event.shiftKey || !(event.target instanceof Element)) return
      const link = event.target.closest('a[href]')
      if (!(link instanceof HTMLAnchorElement) || link.target === '_blank' || link.hasAttribute('download')) return
      if (link.href.split('#')[0] === window.location.href.split('#')[0] || window.confirm(question)) return
      event.preventDefault()
      event.stopImmediatePropagation()
    }
    const onHistory = (event: PopStateEvent) => {
      if (leaving) {
        // Next.js ignores an entry without its own state, which Payload leaves behind for a list that was opened directly.
        if (!event.state) window.location.reload()
      } else if (window.location.href === address) {
        if (!window.confirm(question)) return cover()
        leaving = true
        window.removeEventListener('beforeunload', onUnload)
        window.history.back()
      }
    }
    cover()
    window.addEventListener('beforeunload', onUnload)
    window.addEventListener('popstate', onHistory)
    document.addEventListener('click', onClick, true)
    return () => {
      window.removeEventListener('beforeunload', onUnload)
      window.removeEventListener('popstate', onHistory)
      document.removeEventListener('click', onClick, true)
      // Saved, and still on this page: the second entry has done its work.
      if (!leaving && window.location.href === address) window.history.back()
    }
  }, [unsaved, question])
}
