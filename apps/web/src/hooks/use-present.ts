"use client"

import { useViewParams } from "@alter-ego/ui/use-view-params"
import { useSearchParams } from "next/navigation"

/** Whether the URL says ?present=1: the one place Present lives, so a reload or a link keeps it. */
export function useIsPresenting(): boolean {
  return useSearchParams()?.get("present") === "1"
}

/** Present on or off for the page at hand: writes ?present=1 over the other params, or drops it. `href` keeps a link presenting. */
export function usePresent() {
  const present = useIsPresenting()
  const [, go] = useViewParams()
  const setPresent = (on: boolean) => go({ present: on ? "1" : null })
  const href = (path: string) => (present ? `${path}${path.includes("?") ? "&" : "?"}present=1` : path)
  return { present, setPresent, href }
}
