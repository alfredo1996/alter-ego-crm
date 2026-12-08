import { dayLabel, UNTAGGED, type CashRow, type StatementCheck } from "@/lib/cash-book"
import { eurCents } from "@/lib/invoices"

import type { Translator } from "@/lib/translate"
import type { CompanyExpenseCategory, CompanyMovementKind } from "@/types"

/**
 * The Cash Book's words that `lib/cash-book.ts` also gives the MCP in English: said here in the app's language
 * from the same structured values, so the English tool replies stay as they are.
 */

/** "Matches the bank on 07/10/2026", "Missing OUT of €25.00 on 07/10/2026", "Not checked". */
export function statementText(t: Translator, check: StatementCheck): string {
  if (check.status === "not_checked") return t("cashBook.check.notChecked")
  const date = dayLabel(check.day)
  if (check.status === "matches") return t("cashBook.check.matches", { date })
  return t(check.status === "missing_in" ? "cashBook.check.missingIn" : "cashBook.check.missingOut", {
    amount: eurCents(Math.abs(check.difference)),
    date,
  })
}

/** What a difference means, in words: null when the bank and the book agree. */
export function checkDetailText(t: Translator, check: StatementCheck): string | null {
  if (check.status === "missing_in") return t("cashBook.check.detailIn", { amount: eurCents(check.difference) })
  if (check.status === "missing_out") return t("cashBook.check.detailOut", { amount: eurCents(-check.difference) })
  return null
}

/** The heading of the rows to look through, from `rowsSinceCheck`'s `from` and `afterLast`. */
export function sinceText(t: Translator, since: { from: string | null; afterLast: boolean }, day: string): string {
  if (since.from === null) return t("cashBook.check.sinceOpened")
  if (since.afterLast) return t("cashBook.check.sinceLast", { date: dayLabel(since.from) })
  return t("cashBook.check.sinceMonth", { from: dayLabel(since.from), to: dayLabel(day) })
}

const CATEGORIES = {
  rent: "accounting.category.rent",
  software: "accounting.category.software",
  accountant: "accounting.category.accountant",
  insurance: "accounting.category.insurance",
  office_supplies: "accounting.category.office_supplies",
  travel: "accounting.category.travel",
  marketing: "accounting.category.marketing",
  legal: "accounting.category.legal",
  bank_fees: "accounting.category.bank_fees",
  collaborators: "accounting.category.collaborators",
  other: "accounting.category.other",
} as const satisfies Record<CompanyExpenseCategory, string>

/** A cost category's name (the English one is `COST_CATEGORY_LABELS`, which the sheet and the CSV keep). */
export const categoryText = (t: Translator, category: CompanyExpenseCategory): string => t(CATEGORIES[category])

const KINDS = {
  transfer: { in: "accounting.kind.transfer.in", out: "accounting.kind.transfer.out" },
  income: { in: "accounting.kind.income.in", out: "accounting.kind.income.out" },
  client_income: { in: "accounting.kind.client_income.in", out: "accounting.kind.client_income.out" },
  deposit_held: { in: "accounting.kind.deposit_held.in", out: "accounting.kind.deposit_held.out" },
  deposit_paid: { in: "accounting.kind.deposit_paid.in", out: "accounting.kind.deposit_paid.out" },
  capital: { in: "accounting.kind.capital.in", out: "accounting.kind.capital.out" },
  vat: { in: "accounting.kind.vat.in", out: "accounting.kind.vat.out" },
  tax: { in: "accounting.kind.tax.in", out: "accounting.kind.tax.out" },
  compensation: { in: "accounting.kind.compensation.in", out: "accounting.kind.compensation.out" },
  supplier_payment: { in: "accounting.kind.supplier_payment.in", out: "accounting.kind.supplier_payment.out" },
} as const satisfies Record<CompanyMovementKind, { in: string; out: string }>

/** A movement type's name (the English one is `kindLabel`). */
export const kindText = (t: Translator, kind: CompanyMovementKind, direction: "in" | "out"): string => t(KINDS[kind][direction])

/** A row's type, as the sheet names it: a cost with its category (the English one is `rowTypeLabel`). */
export function rowTypeText(t: Translator, row: CashRow): string {
  if (row.kind === "invoice") return t(row.delta < 0 ? "accounting.rowType.creditNote" : "accounting.rowType.clientPayment")
  if (row.kind === "cost") {
    const type = t(row.delta < 0 ? "accounting.rowType.cost" : "accounting.rowType.refund")
    return row.category ? t("accounting.rowType.withCategory", { type, category: categoryText(t, row.category) }) : type
  }
  if (row.kind === "loan") return t(row.delta > 0 ? "accounting.rowType.loan" : "accounting.rowType.loanRepayment")
  return kindText(t, row.kind, row.delta > 0 ? "in" : "out")
}

/** A cost centre's result: Gain or Loss and its size (the English one is `resultLabel`). */
export function resultText(t: Translator, result: number): string {
  if (result === 0) return eurCents(0)
  return t(result > 0 ? "accounting.gain" : "accounting.loss", { amount: eurCents(Math.abs(result)) })
}

/** A cost centre's name: the one for "no cost centre" is said in the language, the others are the owner's own words. */
export const centreText = (t: Translator, name: string): string => (name === UNTAGGED ? t("accounting.untagged") : name)
