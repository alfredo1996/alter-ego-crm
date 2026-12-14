"use client"
import { useTranslations } from "next-intl"

interface SelectAllBannerProps {
  /** Rows on the shown page, and whether they are all selected. */
  pageCount: number
  pageSelected: boolean
  /** Rows matching, over every page, and how many are selected. */
  total: number
  selectedCount: number
  selecting: boolean
  onSelectAll: () => void
  onClear: () => void
}

/**
 * Offered once a whole page is selected: lets the user act on the whole result set (e.g. an entire
 * month, or every row of an account), not just the visible page.
 */
export function SelectAllBanner({ pageCount, pageSelected, total, selectedCount, selecting, onSelectAll, onClear }: SelectAllBannerProps) {
  const t = useTranslations("finance")
  if (pageCount === 0 || !pageSelected || total <= pageCount) return null
  return (
    <div className="mb-2 rounded-md border border-primary/30 bg-primary/5 px-3 py-2 text-sm">
      {selectedCount >= total ? (
        <span className="flex flex-wrap items-center gap-2">
          {t.rich("transactions.banner.all", { total, b: (chunks) => <strong>{chunks}</strong> })}
          <button onClick={onClear} className="font-medium text-primary hover:underline">
            {t("transactions.banner.clear")}
          </button>
        </span>
      ) : (
        <span className="flex flex-wrap items-center gap-2">
          {t("transactions.banner.page", { count: pageCount })}
          <button onClick={onSelectAll} disabled={selecting} className="font-medium text-primary hover:underline disabled:opacity-50">
            {selecting ? t("transactions.banner.selecting") : t("transactions.banner.selectAll", { total })}
          </button>
        </span>
      )}
    </div>
  )
}
