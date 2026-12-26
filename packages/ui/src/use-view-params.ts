"use client"

import { usePathname, useSearchParams } from "next/navigation"
import { startTransition, useEffect, useMemo, useOptimistic } from "react"

import type { MouseEvent } from "react"

const lastSearch = new Map<string, string>()

/** The address a page was last seen with, for a link back to it: `path` alone when it was never seen. */
export function lastAddress(path: string): string {
  const search = lastSearch.get(path)
  return search ? `${path}?${search}` : path
}

/** Forgets every page's last address: a search or a client id in it is the signed-in user's own. */
export function forgetAddresses(): void {
  lastSearch.clear()
}

/**
 * A page's view (tab, filters, pick) in its address, so Back and a link restore it. The page reads `params`, falls back
 * to its default on a value it does not know, and writes with `go`: null is the default and leaves the address clean.
 * The address is replaced, not pushed, and parameters the patch does not name stay. The page needs a Suspense boundary.
 *
 * `push` is the onClick of a <Link> to another view of the page at hand: a plain click pushes its address, so Back
 * returns, without asking the server for it. A modified click keeps the browser's own meaning (new tab). Scrolling is
 * the caller's.
 */
export function useViewParams() {
  const pathname = usePathname()
  // Next draws an address written here in a transition, a moment after the address itself. The page does not wait for
  // it: hours typed in between went into the week just left, and were lost.
  const [search, show] = useOptimistic(useSearchParams().toString())
  const params = useMemo(() => new URLSearchParams(search), [search])
  useEffect(() => {
    // The view only: Present is the current page's, and an old link's ?solution= would redirect away again.
    const view = new URLSearchParams(search)
    view.delete("present")
    view.delete("solution")
    lastSearch.set(pathname, view.toString())
  }, [pathname, search])
  // The native history, which Next keeps in step with useSearchParams: nothing is asked of the server (router.replace
  // could turn a query-only change into a full page load), and a second write in a row reads the first.
  const write = (method: "pushState" | "replaceState", url: string) =>
    startTransition(() => {
      show(new URL(url, window.location.href).searchParams.toString())
      window.history[method](null, "", url)
    })
  const go = (patch: Record<string, string | null>) => {
    const next = new URLSearchParams(window.location.search)
    for (const [key, value] of Object.entries(patch)) {
      if (value) next.set(key, value)
      else next.delete(key)
    }
    const query = next.toString()
    write("replaceState", query ? `${window.location.pathname}?${query}` : window.location.pathname)
  }
  const push = (event: MouseEvent<HTMLAnchorElement>) => {
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
    event.preventDefault()
    // The address already there (a second click) is no new entry, or Back would seem to do nothing.
    if (event.currentTarget.href !== window.location.href) write("pushState", event.currentTarget.href)
  }
  return [params, go, push] as const
}
