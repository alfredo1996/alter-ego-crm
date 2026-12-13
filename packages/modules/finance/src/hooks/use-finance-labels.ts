"use client"

import { useTranslations } from "next-intl"
import { useMemo } from "react"

/**
 * The words of the finance option tables (lib/options.ts keeps the values and English labels the MCP and the
 * tests read), in the language in use. A custom account type is data: it is shown as the user wrote it.
 */
export function useFinanceLabels() {
  const t = useTranslations("finance.labels")
  return useMemo(() => {
    const accountTypes: Record<string, string> = {
      checking: t("accountType.checking"),
      savings: t("accountType.savings"),
      credit_card: t("accountType.credit_card"),
      cash: t("accountType.cash"),
      investment: t("accountType.investment"),
      loan: t("accountType.loan"),
      other: t("accountType.other"),
    }
    const accountGroups: Record<string, string> = {
      bank: t("accountGroup.bank"),
      cards: t("accountGroup.cards"),
      cash: t("accountGroup.cash"),
      loans: t("accountGroup.loans"),
      investments: t("accountGroup.investments"),
      other: t("accountGroup.other"),
    }
    return {
      accountType: (type: string) => accountTypes[type] ?? type,
      accountGroup: (group: string) => accountGroups[group] ?? group,
    }
  }, [t])
}
