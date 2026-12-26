/**
 * `next/navigation` for component tests, over the real address: what `history.replaceState` or the router writes,
 * `useSearchParams` reads back, as under Next, so a test can follow a view into the URL and out again. Under Next the
 * address changes at once and its readers in a transition, a moment later: here too. A test file that mocks
 * `next/navigation` itself wins.
 */
import { startTransition, useLayoutEffect, useMemo, useState } from "react"

const listeners = new Set<() => void>()
function useAddress(part: "pathname" | "search"): string {
  const [value, setValue] = useState(window.location[part])
  useLayoutEffect(() => {
    const read = () => startTransition(() => setValue(window.location[part]))
    listeners.add(read)
    return () => {
      listeners.delete(read)
    }
  }, [part])
  return value
}

// Next patches the history the same way, so a write from the page itself renders its readers.
for (const method of ["pushState", "replaceState"] as const) {
  const write = window.history[method].bind(window.history)
  window.history[method] = (data, unused, url) => {
    write(data, unused, url)
    listeners.forEach((listener) => listener())
  }
}

/** Goes to `url` as a link on the page would. */
export const goTo = (url: string): void => window.history.replaceState(null, "", url)

const router = { push: goTo, replace: goTo, prefetch: () => {}, back: () => {}, forward: () => {}, refresh: () => {} }
export const useRouter = () => router
export const usePathname = () => useAddress("pathname")
export function useSearchParams(): URLSearchParams {
  const search = useAddress("search")
  return useMemo(() => new URLSearchParams(search), [search])
}
