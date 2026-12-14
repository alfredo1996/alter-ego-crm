import { Button } from "@alter-ego/ui/ui/button"
import { ChevronLeft, ChevronRight } from "lucide-react"
import { useTranslations } from "next-intl"


interface PaginationFooterProps {
  page: number
  pageSize: number
  /** Rows on this page. */
  shown: number
  total: number
  onPageChange: (page: number) => void
}

/** "1–50 of 52" and Previous / Page 1 of 2 / Next, for the foot of a transaction list's card. */
export function PaginationFooter({ page, pageSize, shown, total, onPageChange }: PaginationFooterProps) {
  const t = useTranslations("finance")
  const totalPages = Math.ceil(total / pageSize)
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 py-3 pr-4 pl-5">
      <span className="text-[13px] text-muted-foreground">
        {t.rich("transactions.pagination.range", { from: page * pageSize + 1, to: page * pageSize + shown, total, n: (chunks) => <span className="tabular-nums">{chunks}</span> })}
      </span>
      {totalPages > 1 && (
        <div className="flex items-center gap-2">
          <Button variant="outline" size="lg" disabled={page === 0} onClick={() => onPageChange(Math.max(0, page - 1))}>
            <ChevronLeft className="h-4 w-4" />
            {t("transactions.pagination.previous")}
          </Button>
          <span className="px-1.5 text-[13px] text-muted-foreground">
            {t("transactions.pagination.page", { page: page + 1, pages: totalPages })}
          </span>
          <Button variant="outline" size="lg" disabled={page >= totalPages - 1} onClick={() => onPageChange(page + 1)}>
            {t("transactions.pagination.next")}
            <ChevronRight className="h-4 w-4" />
          </Button>
        </div>
      )}
    </div>
  )
}
