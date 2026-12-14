import { getAppLanguage, INTL_LOCALE } from "@alter-ego/kernel/locale"

/** A month name opens lowercase in Italian: a line that starts with one still starts with a capital. */
export const capitalize = (text: string) => text.charAt(0).toUpperCase() + text.slice(1)

/** "59.0%" or "59,0%": a percentage with one decimal, as the language writes it. */
export function percentOneDecimal(value: number): string {
  return `${new Intl.NumberFormat(INTL_LOCALE[getAppLanguage()], { minimumFractionDigits: 1, maximumFractionDigits: 1 }).format(value)}%`
}
