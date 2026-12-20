import { readFileSync } from "node:fs"

import { strToU8, zipSync } from "fflate"
import { describe, expect, it } from "vitest"

import { expandInvoiceFiles, readImport } from "../invoice-files-zip"

import type { Client, CompanyExpense } from "@/types"

const dir = "src/lib/__tests__/fixtures/fattura-pa"
const bytes = (name: string) => new Uint8Array(readFileSync(`${dir}/${name}`))
const at = new Date(2026, 0, 1)
const rossi: Client = {
  id: "c2", userId: "u1", name: "Rossi Consulting Srl", vatNumber: "01234567890", email: null, contactName: null, contactPhone: null, notes: null,
  isActive: true, createdAt: at, updatedAt: at,
}
const existing: CompanyExpense = {
  id: "x1", userId: "u1", description: "Mario Inventato", category: "legal", amount: 1000, date: new Date(2026, 7, 12), isRecurring: false,
  recurrenceMonths: null, notes: null, accountId: null, paidByOwner: false, vat: 0, documentRef: "7", project: null, recurringExpenseId: null,
  dateEstimated: false, importRef: null, collaboratorId: null, engagementId: null, forMonth: null, files: [], createdAt: at, updatedAt: at,
}
const zip = (entries: Record<string, Uint8Array>) => new File([zipSync(entries)], "fatture-dicembre-2026.zip")
const names = (files: File[]) => files.map((f) => f.name)

describe("expandInvoiceFiles", () => {
  it("opens a zip into its invoices, and drops the SdI metadata, folders and junk without a word", async () => {
    const files = await expandInvoiceFiles([
      zip({
        "IT1_a.xml": bytes("standard.xml"),
        "IT1_a_metaDato.xml": strToU8("<ns2:FileMetadati><IdentificativoSdI>1</IdentificativoSdI></ns2:FileMetadati>"),
        "other-metadata.xml": strToU8("<?xml version='1.0'?><ns2:FileMetadati/>"),
        "sub/IT1_b.xml.p7m": bytes("standard.xml.p7m"),
        "__MACOSX/._IT1_a.xml": strToU8("x"),
        "readme.txt": strToU8("hello"),
        "scan.pdf": strToU8("%PDF-1.4"),
      }),
      new File(["<a/>"], "loose.xml"),
    ])
    expect(names(files).sort()).toEqual(["IT1_a.xml", "IT1_b.xml.p7m", "loose.xml", "scan.pdf"])
  })
})

describe("readImport", () => {
  it("sorts a zip of three invoices, one recorded already, with a metadata file, and lists the rest apart", async () => {
    const files = await expandInvoiceFiles([
      zip({
        "IT_standard.xml": bytes("standard.xml"),
        "IT_reverse.xml": bytes("reverse-charge.xml"),
        "IT_foreign.xml": bytes("foreign-supplier.xml"),
        "IT_issued.xml": bytes("withholding.xml"),
        "IT_a_metaDato.xml": strToU8("<ns2:FileMetadati/>"),
        "scan.pdf": strToU8("%PDF-1.4"),
      }),
    ])
    const { rows, apart } = await readImport(files, { clients: [rossi], expenses: [existing] })
    expect(rows.map((r) => [r.file.name, r.draft.description, r.draft.documentRef, r.draft.amount, r.duplicate?.id])).toEqual([
      ["IT_standard.xml", "Studio Esempio S.r.l.", "112/2026", "1130.00", undefined],
      ["IT_reverse.xml", "Mario Inventato", "7", "1000.00", "x1"],
      ["IT_foreign.xml", "Acme Cloud Ltd", "INV-8812", "49.00", undefined],
    ])
    expect(apart.map((a) => [a.file.name, a.kind === "issued" ? a.client.name : a.error.code])).toEqual([
      ["IT_issued.xml", "Rossi Consulting Srl"],
      ["scan.pdf", "pdf"],
    ])
  })

  it("lists a file that is not an invoice, in a zip or loose, as unreadable", async () => {
    const { rows, apart } = await readImport([new File(["not xml at all"], "bad.xml")], { clients: [], expenses: [] })
    expect(rows).toEqual([])
    expect(apart.map((a) => [a.file.name, a.kind === "unreadable" && a.error.code])).toEqual([["bad.xml", "notXml"]])
  })
})
