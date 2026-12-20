import { readFileSync } from "node:fs"

import { describe, expect, it } from "vitest"

import { costDraft, duplicateCost, fileSide, invoiceDraft, parseFatturaPA, readInvoiceBytes, vatKey } from "@/lib/fattura-pa"

import type { Client, CompanyExpense, Invoice } from "@/types"

const dir = "src/lib/__tests__/fixtures/fattura-pa"
const read = (name: string) => parseFatturaPA(readFileSync(`${dir}/${name}`, "utf8"))
const at = new Date(2026, 0, 1)

const client = (id: string, name: string, vatNumber: string | null): Client => ({
  id, userId: "u1", name, vatNumber, email: null, contactName: null, contactPhone: null, notes: null, isActive: true, createdAt: at, updatedAt: at,
})
const invoice = (id: string, number: string): Invoice => ({
  id, userId: "u1", clientId: "c1", engagementId: null, number, yearMonth: "2026-09", fromMonth: null, amount: 1000, vat: 220,
  dueDate: null, paidDate: null, paidAccountId: null, files: [], createdAt: at, updatedAt: at,
})
const cost = (o: Partial<CompanyExpense>): CompanyExpense => ({
  id: "x1", userId: "u1", description: "Studio Neri", category: "accountant", amount: 100, date: new Date(2026, 5, 1), isRecurring: false,
  recurrenceMonths: null, notes: null, accountId: null, paidByOwner: false, vat: 22, documentRef: null, project: null, recurringExpenseId: null,
  dateEstimated: false, importRef: null, collaboratorId: null, engagementId: null, forMonth: null, files: [], createdAt: at, updatedAt: at, ...o,
})

// 09999999991 is Cliente Prova S.r.l. in the fixtures, 01234567890 is Rossi Consulting Srl.
const clients = [client("c1", "Cliente Prova S.r.l.", "09999999991"), client("c2", "Rossi Consulting Srl", "IT01234567890")]

describe("vatKey", () => {
  it.each([
    ["IT09999999991", "09999999991"],
    ["it 09999999991 ", "09999999991"],
    ["09999999991", "09999999991"],
    ["IE1234567AB", "IE1234567AB"],
  ])("reads %s as %s", (given, key) => expect(vatKey(given)).toBe(key))
})

describe("fileSide", () => {
  it("is issued when the customer's VAT number is a client's, with or without the IT prefix on either side", () => {
    expect(fileSide(read("standard.xml"), clients)).toEqual({ side: "issued", client: clients[0] })
    expect(fileSide(read("withholding.xml"), clients)).toEqual({ side: "issued", client: clients[1] })
  })

  it("is received otherwise, and says when the supplier is a client", () => {
    expect(fileSide(read("reverse-charge.xml"), [clients[1]!])).toEqual({ side: "received", supplierIsClient: false })
    expect(fileSide(read("standard.xml"), [client("c3", "Studio Esempio", "IT09999999990")])).toEqual({ side: "received", supplierIsClient: true })
  })

  it("never matches a client with no VAT number", () => {
    expect(fileSide(read("credit-note.xml"), [client("c4", "No VAT", null), client("c5", "Empty", "")])).toEqual({ side: "received", supplierIsClient: false })
  })
})

describe("invoiceDraft", () => {
  it("fills an issued TD01 from its numbers: the client by VAT, the net and VAT summed over two rates, the first due date", () => {
    expect(invoiceDraft(read("standard.xml"), { clients, invoices: [] })).toEqual({
      client: clients[0], number: "112/2026", net: "1130.00", vat: "224.60", dueDate: "2026-10-30", credit: false, corrects: null,
    })
  })

  it("creates no client when none matches", () => {
    const d = invoiceDraft(read("reverse-charge.xml"), { clients: [clients[1]!], invoices: [] })
    expect(d).toMatchObject({ client: null, number: "7", net: "1000.00", vat: "0.00", dueDate: "" })
    expect(clients).toHaveLength(2)
  })

  it("makes a TD04 a credit note, and finds the invoice it corrects through DatiFattureCollegate", () => {
    const original = invoice("i112", "112/2026")
    expect(invoiceDraft(read("stated-rows.xml"), { clients, invoices: [invoice("i1", "1/2026"), original] })).toMatchObject({
      credit: true, number: "NC-7", net: "208.00", vat: "45.76", corrects: original,
    })
    expect(invoiceDraft(read("stated-rows.xml"), { clients, invoices: [] }).corrects).toBeNull()
  })

  it("reads a signed .p7m as the XML inside it", () => {
    const f = readInvoiceBytes(new Uint8Array(readFileSync(`${dir}/standard.xml.p7m`)), "p7m")
    expect(invoiceDraft(f, { clients, invoices: [] })).toMatchObject({ number: "112/2026", net: "1130.00", vat: "224.60" })
  })
})

describe("costDraft", () => {
  it("fills a received TD01: the supplier, the document, the taxable total and the VAT the file states, the due date quoted", () => {
    expect(costDraft(read("standard.xml"), { expenses: [] })).toEqual({
      description: "Studio Esempio S.r.l.", documentRef: "112/2026", date: "2026-09-30", amount: "1130.00", vat: "224.60",
      notes: "Due 30 Oct 2026.", category: "other",
    })
  })

  it("starts the VAT at 0 for a reverse-charge Natura, though the file may state some", () => {
    const f = read("reverse-charge.xml")
    f.summary[0]!.vat = "5.00"
    expect(costDraft(f, { expenses: [] })).toMatchObject({ description: "Mario Inventato", amount: "1000.00", vat: "0.00", notes: "" })
  })

  it("starts the VAT at 0 for a supplier outside Italy", () => {
    const f = read("foreign-supplier.xml")
    f.summary[0]!.vat = "10.78"
    expect(costDraft(f, { expenses: [] })).toMatchObject({ description: "Acme Cloud Ltd", documentRef: "INV-8812", amount: "49.00", vat: "0.00", notes: "Due 1 Dec 2026." })
  })

  it("quotes withholding, pension fund and stamp duty in the notes as the file states them, and never adds them", () => {
    expect(costDraft(read("withholding.xml"), { expenses: [] })).toMatchObject({
      amount: "832.00",
      vat: "183.04",
      notes: "Due 31 Dec 2026. Withholding €160.00 (20%), pension fund €32.00, and stamp duty €2.00, as the file states them. The file asks for €855.04.",
    })
  })

  it("takes the category of the last cost whose description is the supplier's name", () => {
    const expenses = [
      cost({ id: "a", description: "Studio Neri", category: "legal", date: new Date(2026, 1, 1) }),
      cost({ id: "b", description: " studio neri ", category: "accountant", date: new Date(2026, 8, 1) }),
      cost({ id: "c", description: "Studio Neri, October", category: "marketing", date: new Date(2026, 9, 1) }),
    ]
    expect(costDraft(read("withholding.xml"), { expenses }).category).toBe("accountant")
    expect(costDraft(read("foreign-supplier.xml"), { expenses }).category).toBe("other")
  })
})

describe("duplicateCost", () => {
  const d = costDraft(read("withholding.xml"), { expenses: [] })
  it("finds a cost with the same document number and amount", () => {
    const same = cost({ id: "same", documentRef: "31/2026", amount: 832 })
    expect(duplicateCost([cost({ documentRef: "31/2026", amount: 100 }), cost({ documentRef: "32/2026", amount: 832 }), same], d)).toBe(same)
  })
  it("finds none without a document number", () => {
    expect(duplicateCost([cost({ documentRef: null, amount: 832 })], { ...d, documentRef: "" })).toBeUndefined()
  })
})
