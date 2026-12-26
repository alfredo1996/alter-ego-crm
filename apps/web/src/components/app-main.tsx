"use client"

import { usePathname } from "next/navigation"
import { useTranslations } from "next-intl"
import { Suspense, useEffect, useLayoutEffect } from "react"

import { useIsPresenting } from "@/hooks/use-present"
import { areaOf } from "@/lib/nav"

import type { CSSProperties, ReactNode } from "react"

/** While a solution is presented the chrome is gone, and so is the area's name over the title (tokens.css). */
function PresentFlag() {
  const inPresent = useIsPresenting()
  const path = usePathname()
  const presenting = inPresent && !!path?.startsWith("/solutions")
  useLayoutEffect(() => {
    if (!presenting) return
    document.documentElement.dataset.present = "1"
    return () => {
      delete document.documentElement.dataset.present
    }
  }, [presenting])
  return null
}

/**
 * The page column. In a plugin's area it carries the area (tokens.css gives the active tab its colour) and
 * puts it on <html> too, so the primary and the ring follow it into every dialog, sheet and popover, which
 * are portalled out of <main> and the area's name, which the page kit's header prints above the h1 as a small
 * label (--area-label); Settings is in no area and keeps the indigo primary and no label.
 */
export function AppMain({ className, children }: { className?: string; children: ReactNode }) {
  const area = areaOf(usePathname())
  const t = useTranslations()
  // After hydration, so server and client markup match; cleared on leaving the area (Settings is indigo).
  useLayoutEffect(() => {
    if (!area) return
    const root = document.documentElement
    root.dataset.area = area
    root.dataset.takeArea = ""
    return () => {
      delete root.dataset.area
      delete root.dataset.takeArea
    }
  }, [area])
  // A section link (<a href="#x">) makes a history entry with no state, and Next's Back ignores such an entry: the
  // address changed and the page stayed. Next's replaceState writes its own state on it.
  useEffect(() => {
    // The state of the entry a section link leaves, which is the same page's.
    let left: { path: string; state: unknown } | undefined
    const remember = ({ target }: Event) => {
      if (target instanceof Element && target.closest('a[href^="#"]')) left = { path: window.location.pathname, state: window.history.state }
    }
    const adopt = () => {
      if (window.history.state) return
      const { pathname, href } = window.location
      // Next writes a new entry's state only when React commits, and a second jump can come first. The state just
      // left has Next's mark, so it lands at once; the write after it keeps it and tells Next the address.
      if (left?.path === pathname) window.history.replaceState(left.state, "", href)
      window.history.replaceState(null, "", href)
    }
    window.addEventListener("click", remember, true)
    window.addEventListener("hashchange", adopt)
    return () => {
      window.removeEventListener("click", remember, true)
      window.removeEventListener("hashchange", adopt)
    }
  }, [])
  // The label is a CSS string: JSON.stringify quotes it and escapes what a name may hold.
  const style = area ? ({ "--area-label": JSON.stringify(t(`nav.group.${area}`)) } as CSSProperties) : undefined
  return (
    <main data-area={area ?? undefined} style={style} className={`group/area ${className ?? ""}`}>
      <Suspense fallback={null}>
        <PresentFlag />
      </Suspense>
      {children}
    </main>
  )
}
