import { readFileSync } from "node:fs"

import { strToU8, zipSync } from "fflate"
import { describe, expect, it } from "vitest"

import { INVOICE_FILE_MAX_BYTES, INVOICE_FILE_NAME_MAX } from "../invoice-files"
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
const xml = (name: string) => new File([bytes(name) as BlobPart], `${name}`)
const text = (name: string) => new TextDecoder().decode(bytes(name))
/** standard.xml with `count` invoices in the one file. */
const several = (count: number) => {
  const x = text("standard.xml")
  const body = x.slice(x.indexOf("<FatturaElettronicaBody>"), x.lastIndexOf("</FatturaElettronicaBody>") + "</FatturaElettronicaBody>".length)
  return new File([x.replace(body, body.repeat(count))], "several.xml")
}
const asType = (name: string, docType: string) => new File([text(name).replace(/<TipoDocumento>\w+</, `<TipoDocumento>${docType}<`)], `${docType}.xml`)

describe("expandInvoiceFiles", () => {
  it("opens a zip into its invoices, and drops the SdI metadata, folders and junk without a word", async () => {
    const { files, unopened } = await expandInvoiceFiles([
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
    expect(unopened).toEqual([])
  })

  it("sets a zip it cannot open apart, and still opens the others", async () => {
    const { files, unopened } = await expandInvoiceFiles([new File(["garbage"], "x.zip"), zip({ "IT1_a.xml": bytes("standard.xml") })])
    expect(names(files)).toEqual(["IT1_a.xml"])
    expect(unopened.map((u) => [u.file.name, u.reason])).toEqual([["x.zip", "zip"]])
  })

  it("stops opening zips once what they hold together passes the cap, and says which", async () => {
    const a = strToU8(text("standard.xml"))
    const { files, unopened } = await expandInvoiceFiles(
      [zip({ "a.xml": a }), new File([zipSync({ "b.xml": a })], "second.zip")],
      { maxBytes: a.length + 10 },
    )
    expect(names(files)).toEqual(["a.xml"])
    expect(unopened.map((u) => [u.file.name, u.reason])).toEqual([["second.zip", "size"]])
  })
})

describe("readImport", () => {
  it("sorts a zip of three invoices, one recorded already, with a metadata file, and lists the rest apart", async () => {
    const { rows, apart } = await readImport(
      [
      zip({
        "IT_standard.xml": bytes("standard.xml"),
        "IT_reverse.xml": bytes("reverse-charge.xml"),
        "IT_foreign.xml": bytes("foreign-supplier.xml"),
        "IT_issued.xml": bytes("withholding.xml"),
        "IT_a_metaDato.xml": strToU8("<ns2:FileMetadati/>"),
        "scan.pdf": strToU8("%PDF-1.4"),
      }),
      ],
      { clients: [rossi], expenses: [existing] },
    )
    expect(rows.map((r) => [r.file.name, r.draft.description, r.draft.documentRef, r.draft.amount, r.repeat])).toEqual([
      ["IT_standard.xml", "Studio Esempio S.r.l.", "112/2026", "1130.00", undefined],
      ["IT_reverse.xml", "Mario Inventato", "7", "1000.00", undefined],
      ["IT_foreign.xml", "Acme Cloud Ltd", "INV-8812", "49.00", undefined],
    ])
    expect(apart.map((a) => [a.file.name, a.kind === "issued" ? a.client.name : a.kind === "unreadable" && a.error.code])).toEqual([
      ["IT_issued.xml", "Rossi Consulting Srl"],
      ["scan.pdf", "pdf"],
    ])
  })

  it("lists a file that is not an invoice, in a zip or loose, as unreadable", async () => {
    const { rows, apart } = await readImport([new File(["not xml at all"], "bad.xml")], { clients: [], expenses: [] })
    expect(rows).toEqual([])
    expect(apart.map((a) => [a.file.name, a.kind === "unreadable" && a.error.code])).toEqual([["bad.xml", "notXml"]])
  })

  it("lists a received credit note, a file of several invoices and an integration document apart, as refused, and adds none", async () => {
    const { rows, apart } = await readImport(
      [xml("stated-rows.xml"), several(2), asType("standard.xml", "TD17"), xml("foreign-supplier.xml")],
      { clients: [], expenses: [] },
    )
    expect(rows.map((r) => r.file.name)).toEqual(["foreign-supplier.xml"])
    expect(apart.map((a) => [a.file.name, a.kind === "refused" && a.refusal])).toEqual([
      ["stated-rows.xml", { kind: "credit" }],
      ["several.xml", { kind: "several", count: 2 }],
      ["TD17.xml", { kind: "integration" }],
    ])
  })

  it("keeps an issued credit note under issued, to record as an invoice", async () => {
    const { apart } = await readImport([xml("stated-rows.xml")], {
      clients: [{ ...rossi, id: "c1", vatNumber: "IT09999999991" }],
      expenses: [],
    })
    expect(apart.map((a) => a.kind)).toEqual(["issued"])
  })

  it("marks an invoice a file earlier in the same import already holds, whatever zip folder it came from", async () => {
    const a = bytes("standard.xml")
    const { rows } = await readImport([zip({ "a/IT1.xml": a, "b/IT1.xml": a }), xml("standard.xml")], { clients: [], expenses: [] })
    expect(rows.map((r) => r.repeat?.file.name)).toEqual([undefined, "IT1.xml", "IT1.xml"])
  })

  it("lists a file over the size cap or with too long a name apart, as the Invoice Files slot would refuse it", async () => {
    const big = new File([new Uint8Array(INVOICE_FILE_MAX_BYTES + 1)], "big.xml")
    const long = new File([bytes("standard.xml") as BlobPart], `${"n".repeat(INVOICE_FILE_NAME_MAX)}.xml`)
    const { rows, apart } = await readImport([big, long], { clients: [], expenses: [] })
    expect(rows).toEqual([])
    expect(apart.map((a) => [a.kind, a.kind === "problem" && a.problem])).toEqual([["problem", "size"], ["problem", "name"]])
  })

  it("opens the zips it can when one is corrupt, and lists the corrupt one apart with its own reason", async () => {
    const { rows, apart } = await readImport([new File(["garbage"], "x.zip"), zip({ "IT1.xml": bytes("standard.xml") })], { clients: [], expenses: [] })
    expect(rows.map((r) => r.file.name)).toEqual(["IT1.xml"])
    expect(apart.map((a) => [a.file.name, a.kind === "unreadable" && a.error.code])).toEqual([["x.zip", "zip"]])
  })

  it("gives a file that fails for no named reason the code 'other', so the Italian page words it", async () => {
    const odd = Object.assign(new File(["x"], "odd.xml"), { arrayBuffer: () => Promise.reject(new Error("disk")) })
    const { apart } = await readImport([odd], { clients: [], expenses: [] })
    expect(apart.map((a) => a.kind === "unreadable" && a.error.code)).toEqual(["other"])
  })
})
