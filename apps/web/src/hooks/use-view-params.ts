"use client"

import { usePathname, useSearchParams } from "next/navigation"
import { useEffect } from "react"

const lastSearch = new Map<string, string>()

/** The address a page was last seen with, for a link back to it: `path` alone when it was never seen. */
export function lastAddress(path: string): string {
  const search = lastSearch.get(path)
  return search ? `${path}?${search}` : path
}

/**
 * A page's view (tab, filters, pick) in its address, so Back and a link restore it. The page reads `params`, falls back
 * to its default on a value it does not know, and writes with `go`: null is the default and leaves the address clean.
 * The address is replaced, not pushed, and parameters the patch does not name stay. The page needs a Suspense boundary.
 */
export function useViewParams() {
  const params = useSearchParams()
  const pathname = usePathname()
  const search = params.toString()
  useEffect(() => {
    // The view only: Present is the current page's, and an old link's ?solution= would redirect away again.
    const view = new URLSearchParams(search)
    view.delete("present")
    view.delete("solution")
    lastSearch.set(pathname, view.toString())
  }, [pathname, search])
  // The native history, which Next keeps in step with useSearchParams: nothing is asked of the server (router.replace
  // could turn a query-only change into a full page load), and a second write in a row reads the first.
  const go = (patch: Record<string, string | null>) => {
    const next = new URLSearchParams(window.location.search)
    for (const [key, value] of Object.entries(patch)) {
      if (value) next.set(key, value)
      else next.delete(key)
    }
    const query = next.toString()
    window.history.replaceState(null, "", query ? `${window.location.pathname}?${query}` : window.location.pathname)
  }
  return [params, go] as const
}
