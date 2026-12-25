import { createTranslator } from "next-intl"
import { describe, expect, it } from "vitest"

import { sdiLabel, sdiToRead } from "@/lib/fic/sdi"
import en from "@/messages/en.json"
import it_ from "@/messages/it.json"

import type { Invoice, InvoiceFic } from "@/types"

const say = (locale: "en" | "it", status: string) =>
  (createTranslator({ locale, messages: locale === "en" ? en : it_ }) as unknown as (key: string) => string)(sdiLabel(status).key)

describe("sdiLabel", () => {
  it.each([
    ["attempt", "Waiting for SDI", "In attesa dello SDI", "info", false],
    ["missing", "Invoice missing", "Fattura mancante", "danger", false],
    ["not_sent", "Not sent", "Non inviata", "neutral", false],
    ["sent", "Delivered", "Consegnata", "success", true],
    ["pending", "Waiting for SDI", "In attesa dello SDI", "info", false],
    ["processing", "Waiting for SDI", "In attesa dello SDI", "info", false],
    ["error", "Error", "Errore", "danger", false],
    ["discarded", "Rejected by SDI · fix it in Fatture in Cloud", "Scartata dallo SDI · correggila in Fatture in Cloud", "danger", false],
    ["not_delivered", "Not delivered: in the customer's cassetto fiscale", "Non consegnata: nel cassetto fiscale del cliente", "info", true],
    ["accepted", "Accepted by the customer", "Accettata dal cliente", "success", true],
    ["rejected", "Rejected by the customer", "Rifiutata dal cliente", "danger", false],
    ["no_response", "No response from the customer", "Nessuna risposta dal cliente", "info", false],
    ["manual_accepted", "Accepted by the customer", "Accettata dal cliente", "success", true],
    ["manual_rejected", "Rejected by the customer", "Rifiutata dal cliente", "danger", true],
    ["brand_new", "Unknown status", "Stato sconosciuto", "neutral", false],
    // A name every object has is still unknown.
    ["toString", "Unknown status", "Stato sconosciuto", "neutral", false],
  ])("%s", (status, english, italian, tone, final) => {
    expect([say("en", status), say("it", status), sdiLabel(status).tone, sdiLabel(status).final]).toEqual([english, italian, tone, final])
  })
})

describe("sdiToRead", () => {
  const now = new Date("2026-12-25T12:00:00Z")
  const ago = (minutes: number) => new Date(now.getTime() - minutes * 60_000)
  const invoice = (id: string, fic: Partial<InvoiceFic> | null = {}) =>
    ({ id, fic: fic && { documentId: 1, companyId: 1, createdAt: ago(100), sentAt: ago(90), ...fic } }) as Invoice
  const checked = (status: string, minutes: number) => ({ sdi: { status, reason: null, code: null, date: null, checkedAt: ago(minutes) } })
  const ids = (invoices: Invoice[]) => sdiToRead(invoices, now, 1).map((i) => i.id)

  it("reads the sent ones whose status can still change and weren't checked in the last 5 minutes", () => {
    expect(
      ids([
        invoice("by-hand", null),
        invoice("not-sent", { sentAt: null }),
        invoice("elsewhere", { companyId: 2 }),
        invoice("never-read"),
        invoice("just-read", checked("pending", 2)),
        invoice("read-before", checked("pending", 6)),
        invoice("delivered", checked("sent", 600)),
        invoice("discarded", checked("discarded", 6)),
      ]),
    ).toEqual(["never-read", "read-before", "discarded"])
  })
  it("reads at most the 40 sent most recently", () => {
    const fifty = Array.from({ length: 50 }, (_, n) => invoice(`i${n}`, { sentAt: ago(1000 - n) }))
    expect(ids(fifty)).toEqual(Array.from({ length: 40 }, (_, n) => `i${49 - n}`))
  })
})
