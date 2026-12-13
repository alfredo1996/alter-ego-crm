"use client"

import { useTranslations } from "next-intl"
import { useCallback } from "react"

import { SEED_KEYS, seedKey } from "../lib/categories"

/**
 * A category's name in the language in use. A built-in that still has its seed name is translated by that
 * identity; a name the user typed (their own category, or a built-in they renamed) is data and comes back as is.
 */
export function useCategoryName() {
  const t = useTranslations("finance.categorySeeds")
  return useCallback(
    (category: { name: string; isDefault?: boolean }) => {
      const key = seedKey(category.name)
      return category.isDefault && SEED_KEYS.has(key) ? t(`${key}` as never) : category.name
    },
    [t],
  )
}
