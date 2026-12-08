import { costDescription, kindLabel, transferDescription } from "@/lib/cash-book"
import { CATEGORY, DESCRIPTION, MOVEMENT } from "@/lib/prima-nota-workbook-labels"

import type { CompanyExpenseCategory, CompanyMovementKind } from "@/types"

/**
 * The description a dialog saves when the owner types none, in the language in use. English is the app's own
 * words (what the MCP tools save too); Italian is, word for word, what the prima nota workbook writes for that
 * default, read from the workbook's labels so the two cannot drift. A saved value is never translated afterwards.
 */
export type DefaultLanguage = "en" | "it"

export const defaultCost = (lang: DefaultLanguage, category: CompanyExpenseCategory, refund: boolean): string =>
  lang === "en" ? costDescription(category, refund) : refund ? DESCRIPTION.refundOf(CATEGORY[category]) : category === "bank_fees" ? DESCRIPTION.bankFee : CATEGORY[category]

export const defaultTransfer = (lang: DefaultLanguage, from: string, to: string): string =>
  lang === "en" ? transferDescription(to) : DESCRIPTION.transferBetween(from, to)

export const defaultMovement = (lang: DefaultLanguage, kind: CompanyMovementKind, direction: "in" | "out"): string =>
  lang === "en" ? kindLabel(kind, direction) : MOVEMENT[kind][direction]

const LOAN_EN = { in: "Shareholder loan", out: "Shareholder loan repayment" }
const LOAN_EN_TITLE = { in: "Shareholder Loan", out: "Shareholder Loan Repayment" }
/** The Loans dialog saves sentence case, the Cash Book's Loan type Title Case: both are stored data today, and the workbook knows both. */
export const defaultLoan = (lang: DefaultLanguage, direction: "in" | "out", titleCase = false): string =>
  lang === "it" ? (direction === "in" ? DESCRIPTION.loanIn : DESCRIPTION.loanOut) : (titleCase ? LOAN_EN_TITLE : LOAN_EN)[direction]

/** Whether a loan's description is one of the defaults, in either language and either case. */
export const isDefaultLoan = (typed: string, direction: "in" | "out"): boolean =>
  [defaultLoan("en", direction), defaultLoan("it", direction)].some((d) => d.toLowerCase() === typed.toLowerCase())

/**
 * The other descriptions the app writes itself when no one typed them: Mark Paid's bank fee and what the workbook
 * import adds (a split row's parts, notes, a counterparty). Same rule: the language in use at saving, never
 * translated afterwards, the MCP and the server keep English. Italian is the workbook's word where it has one
 * (the bank fee, "nota di credito"), otherwise plain accountant's Italian that the import reads back as it should: bar the bank fee, none starts with a word the import classifies a row by (Incasso, Commissione, Pagamento).
 */
const WORDS = {
  en: {
    bankFeeOn: (numbers: string) => `Bank fee on invoice ${numbers}`,
    part: {
      rent: "rent", deposit: "deposit", contribution: "expense contribution", rentAndContributions: "rent and contributions", refundDeducted: "refund deducted",
    },
    excelRef: (ref: string) => `Excel ref: ${ref}`,
    landlord: "Landlord",
    netOfCredit: (numbers: string) => `Net of credit note ${numbers}`,
    overpayment: (number: string) => `Overpayment on invoice ${number}, to review`,
    payout: "Payout",
    commission: "Platform commission",
    reverseCharge: "Reverse charge",
  },
  it: {
    bankFeeOn: DESCRIPTION.bankFeeOnInvoice,
    part: {
      rent: "affitto", deposit: "deposito cauzionale", contribution: "contributo spese", rentAndContributions: "affitto e contributi", refundDeducted: "rimborso decurtato",
    },
    excelRef: (ref: string) => `Rif. Excel: ${ref}`,
    landlord: "Proprietario",
    netOfCredit: (numbers: string) => `Al netto della nota di credito ${numbers}`,
    overpayment: (number: string) => `Eccedenza sulla fattura ${number}, da verificare`,
    payout: "Accredito piattaforma",
    commission: "Provvigione piattaforma",
    reverseCharge: "Reverse charge",
  },
}
export const words = (lang: DefaultLanguage) => WORDS[lang]

/** A bank fee's invoice numbers ("A, B") when the description is the app's own, saved in either language; null otherwise. */
export function bankFeeNumbers(description: string): string[] | null {
  for (const lang of ["en", "it"] as const) {
    const prefix = WORDS[lang].bankFeeOn("")
    if (description.startsWith(prefix) && description.length > prefix.length) return description.slice(prefix.length).split(", ")
  }
  return null
}
