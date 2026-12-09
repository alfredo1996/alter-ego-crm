import { isoDate } from "@alter-ego/kernel/dates"
import { addDays } from "date-fns"

import { round2 } from "@/lib/cash-book"
import { z } from "@/lib/zod"

const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/)

/** A bank statement as the check needs it: nothing of it is stored. */
export const bankStatementSchema = z.object({
  /** First day the statement covers, "yyyy-MM-dd". */
  from: day,
  /** Last day it covers: the day of the closing balance. */
  to: day,
  /** The balance at the start of `from`. */
  opening: z.number(),
  closing: z.number(),
  entries: z.array(
    z.object({
      day,
      /** + into the account, − out of it. */
      amount: z.number(),
      description: z.string(),
    }),
  ),
})

export type BankStatement = z.infer<typeof bankStatementSchema>

/** A statement refused: `code` says why (and `figures` what the sentence quotes) so the dialog words it in the app's language; `message` stays the English. */
export class StatementError extends Error {
  constructor(
    message: string,
    readonly code: "notCamt" | "noAmount" | "several" | "noBalance" | "notEur" | "noSum",
    readonly figures?: { opening: number; sum: number; closing: number },
  ) {
    super(message)
    this.name = "StatementError"
  }
}
const NOT_CAMT = "This isn't a CAMT.053 bank statement. Export the statement as CAMT.053 (ISO 20022 XML) from your bank."

// By local name: the usual unprefixed export and a prefixed one (ns2:Stmt) both occur. (getElementsByTagNameNS("*")
// does the same in a browser, but happy-dom's XML parser registers no namespaces, so a test could not cover it.)
const all = (el: Element | Document, name: string) => Array.from(el.getElementsByTagName("*")).filter((e) => e.localName === name)
const first = (el: Element | Document, name: string) => all(el, name)[0] ?? null
const text = (el: Element | Document, name: string) => first(el, name)?.textContent?.trim() ?? ""
const dayOf = (el: Element | Document) => (text(el, "Dt") || text(el, "DtTm")).slice(0, 10)
const money = (n: number) => n.toFixed(2)

function signed(el: Element): { amount: number; currency: string } {
  const amt = first(el, "Amt")
  const raw = amt?.textContent?.trim() ?? ""
  const value = Number(raw)
  if (!amt || raw === "" || !Number.isFinite(value)) throw new StatementError("A line in this statement has no amount.", "noAmount")
  return { amount: text(el, "CdtDbtInd") === "DBIT" ? -value : value, currency: amt.getAttribute("Ccy") ?? "" }
}

/**
 * Reads a CAMT.053 statement (ISO 20022 XML) in the browser. Throws an Error with a plain message for a file
 * that isn't one, holds several accounts, or isn't in EUR.
 */
export function parseCamt053(xml: string): BankStatement {
  const doc = new DOMParser().parseFromString(xml, "application/xml")
  const statements = all(doc, "Stmt")
  if (doc.getElementsByTagName("parsererror").length > 0 || statements.length === 0) throw new StatementError(NOT_CAMT, "notCamt")
  if (statements.length > 1) throw new StatementError("This file holds several statements. Export one account at a time.", "several")
  const stmt = statements[0]

  const balance = (...codes: string[]) =>
    all(stmt, "Bal").find((b) => codes.includes(text(b, "Cd")))
  const open = balance("OPBD", "PRCD")
  const close = balance("CLBD")
  if (!open || !close) throw new StatementError("This statement has no opening or closing balance.", "noBalance")

  const entries = all(stmt, "Ntry").map((n) => {
    const { amount, currency } = signed(n)
    return {
      currency,
      day: dayOf(first(n, "BookgDt") ?? n),
      // A reversal's CdtDbtInd is already its own direction (ISO 20022): no flip.
      amount,
      // Add Movement accepts 300 characters.
      description: (text(n, "Ustrd") || text(n, "AddtlNtryInf") || "Bank line").slice(0, 300),
    }
  })
  const o = signed(open)
  const c = signed(close)
  if ([o.currency, c.currency, ...entries.map((e) => e.currency)].some((cur) => cur !== "EUR")) {
    throw new StatementError("Only EUR statements are supported.", "notEur")
  }
  const sum = round2(entries.reduce((t, e) => t + e.amount, o.amount))
  if (sum !== round2(c.amount)) {
    throw new StatementError(
      `The statement doesn't add up: ${money(o.amount)} plus its lines is ${money(sum)}, but it closes at ${money(c.amount)}.`,
      "noSum",
      { opening: o.amount, sum, closing: c.amount },
    )
  }
  const period = first(stmt, "FrToDt")
  // A previous-closing balance is dated the day before the statement starts.
  const opens = period && text(period, "FrDtTm") ? text(period, "FrDtTm").slice(0, 10) : dayOf(open)
  const parsed = bankStatementSchema.safeParse({
    from: !period && text(open, "Cd") === "PRCD" ? isoDate(addDays(new Date(`${opens}T00:00:00`), 1)) : opens,
    to: dayOf(close),
    opening: o.amount,
    closing: c.amount,
    entries: entries.map(({ day, amount, description }) => ({ day, amount, description })),
  })
  if (!parsed.success) throw new StatementError(NOT_CAMT, "notCamt")
  return parsed.data
}
