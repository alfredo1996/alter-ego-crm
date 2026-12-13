import { cn } from "@alter-ego/ui/utils"
import { useTranslations } from "next-intl"

import { useCategoryName } from "../../hooks/use-category-name"

import type { Category } from "../../types"

interface CategoryChipProps {
  /** null or undefined reads "Uncategorized", in sky. */
  category: (Pick<Category, "name" | "color"> & { isDefault?: boolean }) | null | undefined
  /** Dot and name only, no chip background: for option lists and inline text. */
  plain?: boolean
  className?: string
}

/** A category as its colour dot and name. The icon field is a lucide name, never shown as text. */
export function CategoryChip({ category, plain = false, className }: CategoryChipProps) {
  const t = useTranslations("finance.common")
  const nameOf = useCategoryName()
  return (
    <span
      className={cn(
        "inline-flex min-w-0 max-w-full items-center gap-1.5 whitespace-nowrap",
        !plain && "rounded-md px-2 py-0.5 text-[12.5px] leading-4",
        !plain && (category
          ? "bg-muted text-neutral-700 dark:text-neutral-300"
          : "bg-info-soft font-medium text-info-soft-foreground"),
        className
      )}
    >
      {category ? (
        <span aria-hidden className="size-[7px] shrink-0 rounded-full" style={{ backgroundColor: category.color }} />
      ) : (
        <span aria-hidden className="size-2 shrink-0 rounded-full border-[1.5px] border-dashed border-info/50" />
      )}
      <span className="truncate">{category ? nameOf(category) : t("uncategorized")}</span>
    </span>
  )
}
