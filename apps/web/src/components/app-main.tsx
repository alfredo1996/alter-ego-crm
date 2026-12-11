"use client"

import { usePathname } from "next/navigation"
import { useTranslations } from "next-intl"
import { Suspense, useLayoutEffect } from "react"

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
