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
    // Italian would otherwise leave four digits ungrouped ("3392,54").
    useGrouping: "always",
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

const formats = new Map<string, Intl.NumberFormat>()

/** One formatter per language and style. "always": Italian would otherwise leave four digits ungrouped ("2509,15"). */
function numberFormat(key: string, language: AppLanguage, options: Intl.NumberFormatOptions): (amount: number) => string {
  const id = `${language}:${key}`
  let format = formats.get(id)
  if (!format) {
    format = new Intl.NumberFormat(INTL_LOCALE[language], { useGrouping: "always", ...options })
    formats.set(id, format)
  }
  return format.format
}

const euroFormat = (key: string, language: AppLanguage, options: Intl.NumberFormatOptions) =>
  numberFormat(key, language, { style: "currency", currency: "EUR", ...options })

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

/** Always two decimals, "€2,509.15" or "2.509,15 €": an invoice total is the exact figure on the paper. */
export function eurCents(amount: number, language: AppLanguage = getAppLanguage()): string {
  return euroFormat("cents", language, {})(amount)
}

/** "€11K": a bar label too narrow for `eur`. `maxFractionDigits` (default: the Intl default) keeps a decimal, "€14.5K". */
export function eurCompact(amount: number, language: AppLanguage = getAppLanguage(), maxFractionDigits?: number): string {
  return euroFormat(`compact${maxFractionDigits ?? ""}`, language, { notation: "compact", maximumFractionDigits: maxFractionDigits })(amount)
}

/** A plain count or amount without a currency sign, grouped by the language: "5,000" or "5.000". */
export function wholeNumber(amount: number, language: AppLanguage = getAppLanguage()): string {
  return numberFormat("number", language, { maximumFractionDigits: 0 })(amount)
}

/** A quantity of up to two decimals, ungrouped: "12.5" or "12,5" (a contract's days and hours). */
export function decimal(amount: number, language: AppLanguage = getAppLanguage()): string {
  return numberFormat("decimal", language, { maximumFractionDigits: 2, useGrouping: false })(amount)
}

/** 0.25 as "25%": whole percent. */
export function percent(fraction: number, language: AppLanguage = getAppLanguage()): string {
  return numberFormat("percent", language, { style: "percent", maximumFractionDigits: 0 })(fraction)
}

/** An invoice file's own currency, cents shown; an unknown code reads as euros rather than throwing. */
export function money(amount: number, currency: string, language: AppLanguage = getAppLanguage()): string {
  try {
    return numberFormat(`money:${currency}`, language, { style: "currency", currency })(amount)
  } catch {
    return eurCents(amount, language)
  }
}
