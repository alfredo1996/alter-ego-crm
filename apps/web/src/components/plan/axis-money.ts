import { decimal } from "@alter-ego/kernel/currency"
import { getAppLanguage } from "@alter-ego/kernel/locale"

/** "€2.5k" in English, "2,5k €" in Italian: the sign, the abbreviated number and the euro where the language puts it. */
export function abbreviate(v: number): string {
  const a = Math.abs(v)
  const s = a >= 1_000_000 ? `${decimal(+(a / 1_000_000).toFixed(1))}M` : a >= 1_000 ? `${decimal(+(a / 1_000).toFixed(1))}k` : decimal(a)
  return `${v < 0 ? "-" : ""}${getAppLanguage() === "it" ? `${s} €` : `€${s}`}`
}
