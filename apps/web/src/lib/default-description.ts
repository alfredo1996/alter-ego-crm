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
