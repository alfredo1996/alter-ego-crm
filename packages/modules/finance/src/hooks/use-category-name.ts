"use client"

import { useTranslations } from "next-intl"
import { useCallback } from "react"

import { SEED_KEY_BY_NAME } from "../lib/categories"

/**
 * A category's name in the language in use. A built-in that still has its seed name is translated by that
 * identity; a name the user typed (their own category, or a built-in they renamed) is data and comes back as is.
 */
export function useCategoryName() {
  const t = useTranslations("finance.categorySeeds")
  return useCallback(
    (category: { name: string; isDefault?: boolean }) => {
      const key = category.isDefault ? SEED_KEY_BY_NAME.get(category.name) : undefined
      return key ? t(`${key}` as never) : category.name
    },
    [t],
  )
}
