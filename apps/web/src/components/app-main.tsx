"use client"

import { usePathname } from "next/navigation"
import { useTranslations } from "next-intl"

import { areaOf } from "@/lib/nav"

import type { CSSProperties, ReactNode } from "react"

/**
 * The page column. In a plugin's area it carries the area (tokens.css gives the primary, the ring and the
 * active tab its colour) and the area's name, which the page kit's header prints above the h1 as a small
 * label (--area-label); Settings is in no area and keeps the indigo primary and no label.
 */
export function AppMain({ className, children }: { className?: string; children: ReactNode }) {
  const area = areaOf(usePathname())
  const t = useTranslations()
  // The label is a CSS string: JSON.stringify quotes it and escapes what a name may hold.
  const style = area ? ({ "--area-label": JSON.stringify(t(`nav.group.${area}`)) } as CSSProperties) : undefined
  return (
    <main data-area={area ?? undefined} style={style} className={`group/area ${className ?? ""}`}>
      {children}
    </main>
  )
}
