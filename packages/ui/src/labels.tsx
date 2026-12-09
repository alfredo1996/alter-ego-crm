"use client"

import { createContext, useContext, type ReactNode } from "react"

/**
 * The words the kit's components own: a close button's name, a loader's, "Filters", the date presets. The kit
 * never imports an i18n library; the app fills these once, for the language it speaks, and every kit component
 * on every page reads them. The defaults are English, so a kit used without a provider reads as before.
 * `{count}` and `{label}` are filled by `fill`.
 */
export const defaultLabels = {
  close: "Close",
  notifications: "Notifications ({hotkey})",
  notification: "Notification",
  loading: "Loading",
  loadFailed: "Failed to load data",
  tryAgain: "Try Again",
  filters: "Filters",
  filtersCount: "Filters ({count})",
  filtersHint: "Narrow the list. Changes apply at once.",
  done: "Done",
  cancel: "Cancel",
  saving: "Saving…",
  olderEntry: "Show {count} older entry",
  olderEntries: "Show {count} older entries",
  backTo: "Back to ",
  more: " more",
  movedFrom: "moved from",
  movedTo: "moved to",
  onThisPage: "On this page",
  emptySection: "{label} (empty)",
  summary: "Summary",
  month: "Month",
  previousMonth: "Previous month",
  nextMonth: "Next month",
  all: "All",
  dateRange: "Date Range",
  pickDateRange: "Pick a date range",
  today: "Today",
  yesterday: "Yesterday",
  last7Days: "Last 7 days",
  last30Days: "Last 30 days",
  thisMonth: "This month",
  lastMonth: "Last month",
  last3Months: "Last 3 months",
  thisYear: "This year",
}

export type KitLabels = typeof defaultLabels

const KitLabelsContext = createContext<KitLabels>(defaultLabels)

export function KitLabelsProvider({ labels, children }: { labels: KitLabels; children: ReactNode }) {
  return <KitLabelsContext.Provider value={labels}>{children}</KitLabelsContext.Provider>
}

/** The kit's words in the app's language. A component's own prop still wins over them. */
export function useKitLabels(): KitLabels {
  return useContext(KitLabelsContext)
}

/** "Filters ({count})" with count 2 is "Filters (2)". */
export function fill(template: string, values: Record<string, string | number>): string {
  return template.replace(/\{(\w+)\}/g, (whole, key: string) => (key in values ? String(values[key]) : whole))
}

/** One of the kit's words as text, for a component whose render is a bare expression. */
export function KitLabel({ name }: { name: keyof KitLabels }) {
  return <>{useKitLabels()[name]}</>
}
