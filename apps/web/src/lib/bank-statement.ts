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

const NOT_CAMT = "This isn't a CAMT.053 bank statement. Export the statement as CAMT.053 (ISO 20022 XML) from your bank."

// ponytail: unprefixed element names only (the usual export); a prefixed file is refused as not CAMT.053.
const first = (el: Element | Document, name: string) => el.getElementsByTagName(name)[0] ?? null
const text = (el: Element | Document, name: string) => first(el, name)?.textContent?.trim() ?? ""
const dayOf = (el: Element | Document) => text(el, "Dt") || text(el, "DtTm").slice(0, 10)

function signed(el: Element): { amount: number; currency: string } {
  const amt = first(el, "Amt")
  const value = Number(amt?.textContent?.trim())
  if (!amt || !Number.isFinite(value)) throw new Error(NOT_CAMT)
  return { amount: text(el, "CdtDbtInd") === "DBIT" ? -value : value, currency: amt.getAttribute("Ccy") ?? "" }
}

/**
 * Reads a CAMT.053 statement (ISO 20022 XML) in the browser. Throws an Error with a plain message for a file
 * that isn't one, holds several accounts, or isn't in EUR.
 */
export function parseCamt053(xml: string): BankStatement {
  const doc = new DOMParser().parseFromString(xml, "application/xml")
  const statements = doc.getElementsByTagName("Stmt")
  if (doc.getElementsByTagName("parsererror").length > 0 || statements.length === 0) throw new Error(NOT_CAMT)
  if (statements.length > 1) throw new Error("This file holds several statements. Export one account at a time.")
  const stmt = statements[0]

  const balance = (...codes: string[]) =>
    Array.from(stmt.getElementsByTagName("Bal")).find((b) => codes.includes(text(b, "Cd")))
  const open = balance("OPBD", "PRCD")
  const close = balance("CLBD")
  if (!open || !close) throw new Error("This statement has no opening or closing balance.")

  const entries = Array.from(stmt.getElementsByTagName("Ntry")).map((n) => {
    const { amount, currency } = signed(n)
    return {
      currency,
      day: dayOf(first(n, "BookgDt") ?? n),
      // A reversal undoes an earlier line.
      amount: text(n, "RvslInd") === "true" ? -amount : amount,
      description: text(n, "Ustrd") || text(n, "AddtlNtryInf") || "Bank line",
    }
  })
  const o = signed(open)
  const c = signed(close)
  if ([o.currency, c.currency, ...entries.map((e) => e.currency)].some((cur) => cur !== "EUR")) {
    throw new Error("Only EUR statements are supported.")
  }
  const period = first(stmt, "FrToDt")
  return bankStatementSchema.parse({
    from: (period && text(period, "FrDtTm").slice(0, 10)) || dayOf(open),
    to: dayOf(close),
    opening: o.amount,
    closing: c.amount,
    entries: entries.map(({ day, amount, description }) => ({ day, amount, description })),
  })
}
