import {
  startOfMonth,
  endOfMonth,
  subMonths,
  format,
  startOfDay,
  endOfDay,
  getDaysInMonth,
  isLastDayOfMonth,
} from "date-fns"
import { enUS, it as itLocale } from "date-fns/locale"

import { getAppLanguage, INTL_LOCALE, type AppLanguage } from "./locale"

/** Month and day names follow the app's language. Only the helpers below pass it: a bare `format()` stays English. */
export function dateLocale(language: AppLanguage = getAppLanguage()) {
  return language === "it" ? itLocale : enUS
}

export interface DateRange {
  from: Date
  to: Date
}

export function getCurrentMonthRange(now: Date = new Date()): DateRange {
  return {
    from: startOfMonth(now),
    to: endOfMonth(now),
  }
}

export function getLastNMonthsRange(n: number, now: Date = new Date()): DateRange {
  return {
    from: startOfMonth(subMonths(now, n - 1)),
    to: endOfMonth(now),
  }
}

/** Days left in the month `now` falls in, today included (the last day has 1). */
export function daysLeftInMonth(now: Date = new Date()): number {
  return endOfMonth(now).getDate() - now.getDate() + 1
}

export function getDayRange(date: Date): DateRange {
  return {
    from: startOfDay(date),
    to: endOfDay(date),
  }
}

export function formatDate(date: Date, pattern?: string, language: AppLanguage = getAppLanguage()): string {
  return format(date, pattern ?? (language === "it" ? "d MMM yyyy" : "MMM d, yyyy"), { locale: dateLocale(language) })
}

/** "04/12/2026" in both languages (day first), the short numeric form. */
export function formatNumericDate(date: Date, language: AppLanguage = getAppLanguage()): string {
  return new Intl.DateTimeFormat(INTL_LOCALE[language], { day: "2-digit", month: "2-digit", year: "numeric" }).format(date)
}

export function formatMonthYear(date: Date, language: AppLanguage = getAppLanguage()): string {
  return format(date, "MMMM yyyy", { locale: dateLocale(language) })
}

/** "13 Oct" this year, "13 Oct 2024" any other year. */
export function formatShortDate(date: Date, now: Date = new Date(), language: AppLanguage = getAppLanguage()): string {
  return format(date, date.getFullYear() === now.getFullYear() ? "d MMM" : "d MMM yyyy", { locale: dateLocale(language) })
}

/** Parse the "YYYY-MM" the company plan uses for months into a local Date. */
export function parseYearMonth(yearMonth: string): Date {
  const [year, month] = yearMonth.split("-").map(Number)
  return new Date(year, month - 1, 1)
}

/** Render a "YYYY-MM" the company plan uses, "August 2026" by default. `formatMonthYear` takes a Date. */
export function formatYearMonth(yearMonth: string, pattern = "MMMM yyyy", language: AppLanguage = getAppLanguage()): string {
  return format(parseYearMonth(yearMonth), pattern, { locale: dateLocale(language) })
}

/** Mon–Fri count for a month — the default working capacity when no doc overrides it. */
export function weekdaysInMonth(yearMonth: string): number {
  const year = Number(yearMonth.slice(0, 4))
  const month = Number(yearMonth.slice(5, 7))
  let count = 0
  for (let day = new Date(year, month - 1, 1); day.getMonth() === month - 1; day.setDate(day.getDate() + 1)) {
    const dow = day.getDay()
    if (dow >= 1 && dow <= 5) count++
  }
  return count
}

/**
 * Advance a date by the given interval according to the recurrence frequency.
 *
 * `anchorDay` is the day of the month the series was set for. A monthly or yearly step from a month end that
 * cut it short (28 February for the 31st) goes back to it. Any other date keeps its own day, so a schedule
 * whose start date was edited since is not pulled onto the new day.
 */
export function advanceDate(date: Date, frequency: string, interval: number, anchorDay?: number): Date {
  const d = new Date(date)
  switch (frequency) {
    case "daily":
      d.setDate(d.getDate() + interval)
      break
    case "weekly":
      d.setDate(d.getDate() + interval * 7)
      break
    case "monthly":
      d.setMonth(d.getMonth() + interval)
      break
    case "yearly":
      d.setFullYear(d.getFullYear() + interval)
      break
  }
  // A day the target month lacks overflows into the next one (31 January + 1 month = 3 March): take its last day.
  if (frequency === "monthly" || frequency === "yearly") {
    if (d.getDate() !== date.getDate()) d.setDate(0)
    if (anchorDay !== undefined && anchorDay > date.getDate() && isLastDayOfMonth(date)) d.setDate(Math.min(anchorDay, getDaysInMonth(d)))
  }
  return d
}

/**
 * "YYYY-MM-DD" from a Date's *local* components — the value shape
 * `<input type="date">` expects.
 *
 * Deliberately not `toISOString().slice(0, 10)`: dates here are stored as local
 * midnight, which serialises to the previous day at any positive UTC offset
 * (Europe/Rome included), so a date saved as 1 March would render as 28 February.
 */
export function isoDate(date: Date): string {
  return format(date, "yyyy-MM-dd")
}

/** The calendar day of an instant in Rome, whatever zone the process runs in ("YYYY-MM-DD"). */
export function isoDateInRome(date: Date): string {
  // en-CA formats as YYYY-MM-DD.
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Rome", year: "numeric", month: "2-digit", day: "2-digit" }).format(date)
}

/**
 * Makes "local" on the server mean what it means in the browser that wrote the
 * date. Stored dates are instants at the writer's local midnight, so a server
 * left in UTC (App Hosting, Docker) reads 04/09 written in Rome — 03/09 22:00Z —
 * as 3 September: every `isoDate`, day window and month bound drifts a day.
 *
 * Called once from each server entry point, never per caller. An explicit TZ wins.
 */
// ponytail: one zone per deployment; a per-user timezone setting is the upgrade
// path if users outside it ever share a server.
export function pinServerTimeZone(): void {
  process.env.TZ ||= "Europe/Rome"
}

/** The three "YYYY-MM" months of a calendar quarter (q is 1 to 4). */
export function quarterMonths(year: number, q: 1 | 2 | 3 | 4): string[] {
  return [0, 1, 2].map((i) => `${year}-${String((q - 1) * 3 + i + 1).padStart(2, "0")}`)
}
