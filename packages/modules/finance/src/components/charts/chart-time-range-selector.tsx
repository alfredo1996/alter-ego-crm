"use client"


import { SegmentedButtons } from "@alter-ego/ui/page/segmented-buttons"
import { Button } from "@alter-ego/ui/ui/button"
import { X } from "lucide-react"
import { useTranslations } from "next-intl"

export type TimeRange = "1M" | "3M" | "6M" | "1Y" | "All"


interface ChartTimeRangeSelectorProps {
  value: TimeRange
  onChange: (range: TimeRange) => void
  hasBrush?: boolean
  onClearBrush?: () => void
}

/** The chart's range as a segmented control, with Clear zoom beside it once a brush has picked one. */
export function ChartTimeRangeSelector({ value, onChange, hasBrush, onClearBrush }: ChartTimeRangeSelectorProps) {
  const t = useTranslations("finance.chart")
  const ranges = [
    { value: "1M" as const, label: t("1M") },
    { value: "3M" as const, label: t("3M") },
    { value: "6M" as const, label: t("6M") },
    { value: "1Y" as const, label: t("1Y") },
    { value: "All" as const, label: t("All") },
  ]
  return (
    <div className="flex items-center gap-1">
      <SegmentedButtons options={ranges} value={value} onChange={onChange} aria-label={t("range")} />
      {hasBrush && onClearBrush && (
        <Button variant="ghost" size="sm" className="ml-1 text-xs" onClick={onClearBrush}>
          <X className="mr-0.5 h-3 w-3" />
          {t("clearZoom")}
        </Button>
      )}
    </div>
  )
}
