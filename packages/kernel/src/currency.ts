export type Currency = "USD" | "EUR" | "GBP" | "JPY" | "CAD" | "AUD" | "CHF" | "MXN" | "BRL" | "ARS"

const currencyConfig: Record<Currency, { locale: string; minimumFractionDigits: number }> = {
  USD: { locale: "en-US", minimumFractionDigits: 2 },
  EUR: { locale: "de-DE", minimumFractionDigits: 2 },
  GBP: { locale: "en-GB", minimumFractionDigits: 2 },
  JPY: { locale: "ja-JP", minimumFractionDigits: 0 },
  CAD: { locale: "en-CA", minimumFractionDigits: 2 },
  AUD: { locale: "en-AU", minimumFractionDigits: 2 },
  CHF: { locale: "de-CH", minimumFractionDigits: 2 },
  MXN: { locale: "es-MX", minimumFractionDigits: 2 },
  BRL: { locale: "pt-BR", minimumFractionDigits: 2 },
  ARS: { locale: "es-AR", minimumFractionDigits: 2 },
}

export function formatCurrency(
  amount: number,
  currency: Currency,
  locale?: string,
  /** 0 for a chart label: "€2,850". Default: the currency's own. */
  fractionDigits?: number
): string {
  const config = currencyConfig[currency]
  const digits = fractionDigits ?? config.minimumFractionDigits
  return new Intl.NumberFormat(locale ?? config.locale, {
    style: "currency",
    currency,
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  }).format(amount)
}

/** "€4K", "€14.5K": the one short form for chart axes. English digits whatever the locale, so an axis never reads "4 Tsd. €". */
export function formatCompactCurrency(amount: number, currency: Currency): string {
  return new Intl.NumberFormat("en", {
    style: "currency",
    currency,
    notation: "compact",
    minimumFractionDigits: 0,
    maximumFractionDigits: 1,
  }).format(amount)
}

export function parseCurrencyInput(value: string): number | null {
  const cleaned = value.replace(/[^0-9.\-]/g, "")
  const parsed = parseFloat(cleaned)
  return isNaN(parsed) ? null : Math.round(parsed * 100) / 100
}

// ─── The company's euro (CRM and rent) ───────────────────────────────────────

import { getAppLanguage, INTL_LOCALE, type AppLanguage } from "./locale"

const euroFormats = new Map<string, Intl.NumberFormat>()

/** One formatter per language and style. "always": Italian would otherwise leave four digits ungrouped ("2509,15"). */
function euroFormat(key: string, language: AppLanguage, options: Intl.NumberFormatOptions): (amount: number) => string {
  const id = `${language}:${key}`
  let format = euroFormats.get(id)
  if (!format) {
    format = new Intl.NumberFormat(INTL_LOCALE[language], { style: "currency", currency: "EUR", useGrouping: "always", ...options })
    euroFormats.set(id, format)
  }
  return format.format
}

/**
 * Whole euros, "€5,000" (en-IE) or "5.000 €" (it-IT). The company bills in one currency, so these are fixed
 * rather than driven by the user's currency setting; the language comes from `setAppLanguage`.
 */
export function eur(amount: number, language: AppLanguage = getAppLanguage()): string {
  return euroFormat("whole", language, { maximumFractionDigits: 0 })(amount)
}

/** €8,000 when whole, €787.50 when not: a rate or an amendment's € in a sentence, never rounded away. */
export function eurShort(amount: number, language: AppLanguage = getAppLanguage()): string {
  return euroFormat("short", language, { trailingZeroDisplay: "stripIfInteger" })(amount)
}
