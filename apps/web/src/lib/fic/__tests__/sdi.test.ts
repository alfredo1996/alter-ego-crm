import { createTranslator } from "next-intl"
import { describe, expect, it } from "vitest"

import { notIssued, sdiLabel, sdiStatus, sdiToRead, wentToSdi } from "@/lib/fic/sdi"
import en from "@/messages/en.json"
import it_ from "@/messages/it.json"

import type { Invoice, InvoiceFic } from "@/types"

const say = (locale: "en" | "it", status: string) =>
  (createTranslator({ locale, messages: locale === "en" ? en : it_ }) as unknown as (key: string, values: { date: string }) => string)(sdiLabel(status).key, { date: "30 Nov" })

describe("notIssued", () => {
  const at = new Date(2026, 11, 31)
  const link = (sentAt: Date | null, status?: string): InvoiceFic => ({
    documentId: 1, createdAt: at, sentAt, ...(status && { sdi: { status, reason: null, code: null, date: null, checkedAt: at } }),
  })
  it.each([
    ["created, not sent", link(null), undefined, "not_sent"],
    ["sent, not read yet", link(at), undefined, null],
    ["stored as discarded", link(at, "discarded"), undefined, "rejected"],
    ["discarded live, stored as sent", link(at, "sent"), "discarded", "rejected"],
    ["sent live, stored as discarded", link(at, "discarded"), "sent", null],
    ["sent from their site", link(null), "sent", null],
    ["an error", link(at), "error", "not_sent"],
    ["missing", link(at), "missing", "not_sent"],
    ["not_sent live", link(at), "not_sent", "not_sent"],
    ["still waiting", link(at), "attempt", null],
    ["a word not known", link(at), "brand_new", null],
    ["no live status", link(null), null, "not_sent"],
  ])("%s", (_name, fic, live, expected) => {
    expect(notIssued(fic, live)).toBe(expected)
  })
})

describe("sdiLabel", () => {
  it.each([
    ["attempt", "Waiting for SDI", "In attesa dello SDI", "info", false],
    ["missing", "Invoice missing · check it in Fatture in Cloud", "Fattura mancante · controllala in Fatture in Cloud", "danger", false],
    ["not_sent", "Not sent", "Non inviata", "neutral", false],
    ["sent", "Sent 30 Nov", "Inviata 30 Nov", "success", false],
    ["pending", "Waiting for SDI", "In attesa dello SDI", "info", false],
    ["processing", "Waiting for SDI", "In attesa dello SDI", "info", false],
    ["error", "Error · send it again from Fatture in Cloud", "Errore · inviala di nuovo da Fatture in Cloud", "danger", false],
    ["discarded", "Rejected by SDI · fix it in Fatture in Cloud", "Scartata dallo SDI · correggila in Fatture in Cloud", "danger", false],
    ["not_delivered", "Not delivered: in the customer's cassetto fiscale", "Non consegnata: nel cassetto fiscale del cliente", "info", true],
    ["accepted", "Accepted by the customer", "Accettata dal cliente", "success", true],
    ["rejected", "Rejected by the customer · fix it in Fatture in Cloud", "Rifiutata dal cliente · correggila in Fatture in Cloud", "danger", false],
    ["no_response", "No answer from the customer · ask them", "Nessuna risposta dal cliente · chiedi al cliente", "info", false],
    ["manual_accepted", "Accepted by the customer", "Accettata dal cliente", "success", true],
    ["manual_rejected", "Rejected by the customer · fix it in Fatture in Cloud", "Rifiutata dal cliente · correggila in Fatture in Cloud", "danger", false],
    ["brand_new", "Unknown status", "Stato sconosciuto", "neutral", false],
    // A name every object has is still unknown.
    ["toString", "Unknown status", "Stato sconosciuto", "neutral", false],
  ])("%s", (status, english, italian, tone, final) => {
    expect([say("en", status), say("it", status), sdiLabel(status).tone, sdiLabel(status).final]).toEqual([english, italian, tone, final])
  })
})

describe("sdiStatus", () => {
  const sentAt = new Date("2026-11-30T10:00:00Z")
  const sdi = { status: "discarded", reason: null, code: null, date: null, checkedAt: sentAt }
  it.each([
    ["created, not sent", { sentAt: null }, "not_sent"],
    ["sent, never read", { sentAt }, "pending"],
    ["what SDI said last", { sentAt, sdi }, "discarded"],
  ])("%s", (_, fic, status) => {
    expect(sdiStatus({ documentId: 1, createdAt: sentAt, ...fic })).toBe(status)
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
        invoice("delivered", checked("not_delivered", 600)),
        invoice("discarded", checked("discarded", 6)),
      ]),
    ).toEqual(["never-read", "read-before", "discarded"])
  })
  it("reads a `sent` one again until 15 days after it was sent", () => {
    const days = 15 * 24 * 60
    expect(
      ids([
        invoice("inside", { sentAt: ago(days - 1), ...checked("sent", 6) }),
        invoice("over", { sentAt: ago(days), ...checked("sent", 6) }),
        invoice("never-read", { sentAt: ago(days) }),
        invoice("waiting", { sentAt: ago(days), ...checked("pending", 6) }),
      ]),
    ).toEqual(["inside", "never-read", "waiting"])
  })
  it("reads the one asked for first, past the 40", () => {
    const fifty = Array.from({ length: 50 }, (_, n) => invoice(`i${n}`, { sentAt: ago(1000 - n) }))
    expect(sdiToRead(fifty, now, 1, "i0").map((i) => i.id).slice(0, 3)).toEqual(["i0", "i49", "i48"])
  })
  it("reads at most the 40 sent most recently", () => {
    const fifty = Array.from({ length: 50 }, (_, n) => invoice(`i${n}`, { sentAt: ago(1000 - n) }))
    expect(ids(fifty)).toEqual(Array.from({ length: 40 }, (_, n) => `i${49 - n}`))
  })
})

describe("wentToSdi", () => {
  it.each(["attempt", "pending", "processing", "sent", "not_delivered", "discarded", "accepted", "manual_accepted", "rejected", "manual_rejected", "no_response"])(
    "says %s went",
    (status) => expect(wentToSdi(status)).toBe(true),
  )
  it.each(["not_sent", "error", "missing", "brand_new", "unknown", "toString", "", null, undefined])("says %s did not", (status) =>
    expect(wentToSdi(status)).toBe(false),
  )
})
