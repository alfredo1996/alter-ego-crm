/**
 * The kernel's money and date helpers, fixed to English. The app's language is a kernel-wide setting the
 * browser sets; the MCP replies are English whatever it is (#88), so every MCP tool formats through here.
 */
import { eurShort as eurShortIn } from "@alter-ego/kernel/currency"
import { formatYearMonth as formatYearMonthIn } from "@alter-ego/kernel/dates"

export const eurShort = (amount: number) => eurShortIn(amount, "en")
export const formatYearMonth = (yearMonth: string, pattern?: string) => formatYearMonthIn(yearMonth, pattern, "en")
