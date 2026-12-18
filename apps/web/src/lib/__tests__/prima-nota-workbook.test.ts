import { unzipSync, strFromU8 } from "fflate"
import { describe, expect, it } from "vitest"

import { bookRows } from "../cash-book"
import { filesInPeriod } from "../invoice-files"
import { docKey, zipPaths } from "../invoice-files-zip"
import { detect, NO_CHOICES, planImport } from "../prima-nota"
import { buildWorkbook } from "../prima-nota-workbook"
import { workbookBytes } from "../prima-nota-workbook-write"
import { english } from "../translate"
import { readXlsx } from "../xlsx"

import type { WorkbookOptions } from "../prima-nota-workbook"
import type { Cell, CellObject, SheetModel } from "../prima-nota-workbook-model"
import type { CompanyAccount, CompanyExpense, CompanyLoan, CompanyMovement, Invoice } from "@/types"

const at = new Date(2026, 0, 1)
const d = (s: string) => new Date(`${s}T12:00:00`)
const account = (id: string, name: string, o: Partial<CompanyAccount> = {}): CompanyAccount => ({
  id, name, userId: "u", openingBalance: 0, openingDate: d("2026-05-01"), statementBalance: null, statementDate: null, importRef: null, createdAt: at, updatedAt: at, ...o,
})
const file = (name: string, kind: "xml" | "pdf" = "xml") => ({ path: `f/${name}`, name, kind, size: 3, uploadedAt: at })
const expense = (o: Partial<CompanyExpense> & Pick<CompanyExpense, "id" | "amount">): CompanyExpense => ({
  userId: "u", description: "Hosting", category: "software", date: d("2026-06-03"), isRecurring: false, recurrenceMonths: null, notes: null,
  accountId: "main", paidByOwner: false, vat: null, documentRef: null, project: null, recurringExpenseId: null, dateEstimated: false,
  importRef: null, collaboratorId: null, engagementId: null, forMonth: null, files: [file("cost.xml")], createdAt: at, updatedAt: at, ...o,
})
const movement = (o: Partial<CompanyMovement> & Pick<CompanyMovement, "id" | "kind" | "direction" | "amount">): CompanyMovement => ({
  userId: "u", date: d("2026-06-10"), accountId: "main", toAccountId: null, expenseId: null, description: "Row", documentRef: null,
  project: null, counterparty: null, notes: null, dateEstimated: false, importRef: null, createdAt: at, updatedAt: at, ...o,
})
const invoice = (o: Partial<Invoice> & Pick<Invoice, "id" | "number">): Invoice => ({
  userId: "u", clientId: "c1", engagementId: null, fromMonth: null, yearMonth: "2026-05", amount: 1000, vat: 220, dueDate: null,
  paidDate: null, paidAccountId: null, files: [file("inv.xml")], createdAt: at, updatedAt: at, ...o,
})
const loan = (o: Partial<CompanyLoan> & Pick<CompanyLoan, "id">): CompanyLoan => ({
  userId: "u", description: "", direction: "to_company", amount: 500, date: d("2026-05-02"), notes: null, accountId: "main", dateEstimated: false,
  importRef: null, createdAt: at, updatedAt: at, ...o,
})

const ACCOUNTS = [
  account("main", "Main Bank", { statementBalance: 8005, statementDate: d("2026-07-31") }),
  account("second", "Second Bank", { statementBalance: 2700, statementDate: d("2026-07-20") }),
]
const company = {
  invoices: [
    invoice({ id: "i1", number: "1/2026", yearMonth: "2026-05", paidDate: d("2026-06-10"), paidAccountId: "main" }),
    invoice({ id: "i2", number: "2/2026", yearMonth: "2026-06", files: [] }),
    invoice({ id: "cn", number: "NC 1/2026", yearMonth: "2026-07", amount: -100, vat: -22 }),
  ],
  expenses: [
    expense({ id: "rent", amount: 300, description: "Flat rent", category: "rent", project: "Via Esempio", date: d("2026-06-01"), accountId: "second", files: [] }),
    expense({ id: "card", amount: 10, vat: 2, description: "Design tool", paidByOwner: true, accountId: null, date: d("2026-06-28"), project: "Via Esempio", dateEstimated: true }),
    expense({ id: "bill", amount: 500, vat: 110, description: "Studio Rossi fattura 45/2026", category: "accountant", accountId: null, documentRef: "45/2026", date: d("2026-06-20") }),
    expense({ id: "fee", amount: 5, description: "", category: "bank_fees", date: d("2026-07-02") }),
  ],
  movements: [
    movement({ id: "cap", kind: "capital", direction: "in", amount: 10000, date: d("2026-05-05"), description: "Deposito capitale" }),
    movement({ id: "tr", kind: "transfer", direction: "out", amount: 3000, toAccountId: "second", date: d("2026-05-12"), description: "" }),
    movement({ id: "pay", kind: "supplier_payment", direction: "out", amount: 610, expenseId: "bill", date: d("2026-07-05"), description: "Supplier Invoice Payment" }),
  ],
  loans: [loan({ id: "l1" }), loan({ id: "l2", direction: "from_company", amount: 100, date: d("2026-07-14") })],
}
const data = { accounts: ACCOUNTS, ...company, ...bookRows({ accounts: ACCOUNTS, ...company, clients: [], engagements: [] }) }
const customerOf = () => "Client Alfa"
const docs = () => filesInPeriod(data, { from: "2026-05-01", to: "2026-07-31" }, customerOf)
const opts: WorkbookOptions = { from: "2026-05-01", to: "2026-07-31", accountId: null, customerOf, paths: null, today: "2026-12-04" }

const val = (c: Cell | undefined) => (c !== null && typeof c === "object" && !(c instanceof Date) ? ((c as CellObject).v ?? null) : (c ?? null))
const sheet = (name: string, o = opts, dt = data) => buildWorkbook(dt, o).sheets.find((s) => s.name === name) as SheetModel
/** A month sheet as objects keyed by its header. */
const records = (s: SheetModel) => s.rows.slice(1).map((r) => Object.fromEntries(s.rows[0].map((h, i) => [String(h && typeof h === "object" ? (h as CellObject).v : h), val(r[i])])))

describe("a client the app cannot name", () => {
  it("is Cliente sconosciuto in the workbook, whatever the language of the app", () => {
    const names = sheet("Giugno", { ...opts, customerOf: () => null }).rows.map((r) => String(val(r[2]))).filter((d) => /fattura 1\/2026/.test(d))
    expect(names).toEqual(["Incasso fattura 1/2026 – Cliente sconosciuto"])
  })
})

describe("round trip: the workbook the importer reads", () => {
  it("is read back by readXlsx and detect with no error and no rejected row, and the balances agree to the cent", async () => {
    // With the zip's links, so Documento holds HYPERLINK formulas: readXlsx reads them by their cached value (none), detect never looks.
    const built = buildWorkbook(data, { ...opts, paths: zipPaths(docs()) })
    const read = await readXlsx(await workbookBytes(built.sheets))
    const june = read.sheets.find((x) => x.name === "Giugno")!
    const documento = june.rows[0].indexOf("Documento")
    expect(documento).toBe(16)
    expect(june.rows.slice(1).map((r) => r[documento] ?? null)).toEqual([null, null, null, null, null])
    const wb = detect(read.sheets)
    expect(wb.rows.filter((r) => r.rejected)).toEqual([])
    expect(wb.accounts.map((a) => a.name)).toEqual(["Main Bank", "Second Bank"])
    // Each account's Saldo equals the rows' legs up to its date, to the cent.
    for (const a of wb.accounts) {
      const upTo = wb.rows.filter((r) => r.legs.some((l) => l.account === a.key) && r.day <= a.statementDay)
      const book = upTo.flatMap((r) => r.legs).filter((l) => l.account === a.key).reduce((t, l) => Math.round((t + l.amount) * 100) / 100, 0)
      expect({ name: a.name, book }).toEqual({ name: a.name, book: a.statementBalance })
    }
    // Rows carry the app's Cassa, legs, Credito and Debito.
    const shape = wb.rows.map((r) => [r.description, r.cashIn, r.cashOut, r.legs.map((l) => `${l.account}:${l.amount}`).join("|"), r.credit, r.debit])
    expect(shape).toEqual([
      ["Finanziamento soci", 500, null, "new-account:0:500", null, null],
      ["Deposito capitale", 10000, null, "new-account:0:10000", null, null],
      ["Giroconto da Main Bank a Second Bank", null, null, "new-account:0:-3000|new-account:1:3000", null, null],
      ["Emessa fattura 1/2026 – Client Alfa", null, null, "", null, 1220],
      ["Flat rent", null, 300, "new-account:1:-300", null, null],
      ["Incasso fattura 1/2026 – Client Alfa", 1220, null, "new-account:0:1220", null, null],
      ["Studio Rossi fattura 45/2026", null, null, "", null, 610],
      ["Design tool – carta personale", null, null, "", null, 12],
      ["Emessa fattura 2/2026 – Client Alfa", null, null, "", null, 1220],
      ["Commissione bancaria", null, 5, "new-account:0:-5", null, null],
      ["Studio Rossi fattura 45/2026", null, 610, "new-account:0:-610", null, null],
      ["Rimborso finanziamento soci", null, 100, "new-account:0:-100", null, null],
      ["Nota di credito a storno NC 1/2026 – Client Alfa", null, null, "", 122, null],
    ])
  })
})


const row = (month: string, description: string, dt = data, o = opts) => records(sheet(month, o, dt)).find((r) => r.Descrizione === description)!
const heads = (o = opts, dt = data) => sheet("Maggio", o, dt).rows[0].map((h) => val(h))
const day = (v: unknown) => (v as Date).toISOString().slice(0, 10)

describe("the sheets", () => {
  it("are Saldo, one per month of the period, then Verifica", () => {
    expect(buildWorkbook(data, opts).sheets.map((s) => s.name)).toEqual(["Saldo", "Maggio", "Giugno", "Luglio", "Verifica"])
  })

  it("open row 1 with the owner's headers, the app's four added ones filled apart", () => {
    const two = ["Numero Transazione", "Data", "Descrizione", "Numero Fattura", "Entrata di Cassa", "Uscita di Cassa", "Entrata Main Bank", "Uscita Main Bank", "Entrata Second Bank", "Uscita Second Bank", "Credito", "Debito", "Note"]
    expect(heads()).toEqual([...two, "Spesa per Via Esempio", "Tipo", "IVA", "Documento"])
    const one = buildWorkbook(data, { ...opts, accountId: "second" })
    expect(one.sheets[1].rows[0].map((h) => val(h))).toEqual([
      "Numero Transazione", "Data", "Descrizione", "Numero Fattura", "Entrata di Cassa", "Uscita di Cassa", "Entrata Second Bank", "Uscita Second Bank", "Credito", "Debito", "Note", "Spesa per Via Esempio", "Tipo", "IVA", "Documento",
    ])
    const office = { ...data, expenses: [...data.expenses, expense({ id: "o", amount: 9, project: "Office", date: d("2026-05-20") })] }
    const withOffice = { ...data, ...bookRows({ accounts: ACCOUNTS, ...company, expenses: office.expenses, clients: [], engagements: [] }), expenses: office.expenses }
    expect(heads(opts, withOffice).slice(13, 15)).toEqual(["Spesa per Office", "Spesa per Via Esempio"])
    const fills = sheet("Maggio").rows[0].map((h) => (h as CellObject).style)
    expect(fills).toEqual(["head", "added", ...Array(11).fill("head"), "head", "added", "added", "added"])
  })
})

describe("the rows", () => {
  it("put a transfer on one row, the Cassa columns empty", () => {
    const r = row("Maggio", "Giroconto da Main Bank a Second Bank")
    expect([r["Entrata di Cassa"], r["Uscita di Cassa"], r["Uscita Main Bank"], r["Entrata Second Bank"], r.Tipo]).toEqual([null, null, 3000, 3000, "Giroconto"])
  })

  it("make a money row's Cassa equal its account leg", () => {
    const r = row("Giugno", "Incasso fattura 1/2026 – Client Alfa")
    expect([r["Entrata di Cassa"], r["Entrata Main Bank"], r["Uscita di Cassa"], r["Numero Fattura"], r.Tipo, day(r.Data)]).toEqual([1220, 1220, null, "1/2026", "Incasso fattura", "2026-06-10"])
  })

  it("put an issued invoice in Debito on its month's last day, with the accrual note", () => {
    const r = row("Maggio", "Emessa fattura 1/2026 – Client Alfa")
    expect([r.Debito, r.Credito, day(r.Data), r.Note, r.Tipo, r.IVA]).toEqual([1220, null, "2026-05-31", "competenza maggio: data di emissione non registrata; incassata il 10/06/2026", "Fattura emessa", 220])
    expect(row("Giugno", "Emessa fattura 2/2026 – Client Alfa").Note).toBe("competenza giugno: data di emissione non registrata; da incassare; file mancante")
  })

  it("put a credit note in Credito", () => {
    const r = row("Luglio", "Nota di credito a storno NC 1/2026 – Client Alfa")
    expect([r.Credito, r.Debito, r.Tipo, day(r.Data)]).toEqual([122, null, "Nota di credito", "2026-07-31"])
  })

  it("put a cost on the owner's card in Debito with its note, and an estimated date said", () => {
    const r = row("Giugno", "Design tool – carta personale")
    expect([r.Debito, r.Note, r.Tipo, r["Spesa per Via Esempio"], r.IVA]).toEqual([12, "pagato con la carta personale del socio: la società gli deve l'importo; data stimata", "Spesa con carta personale", "X", 2])
  })

  it("put a supplier invoice owed in Debito on its date, its payment a separate money row", () => {
    const bill = records(sheet("Giugno")).find((r) => r.Debito === 610)!
    expect([bill.Descrizione, day(bill.Data), bill.Note, bill.Tipo, bill["Numero Fattura"]]).toEqual(["Studio Rossi fattura 45/2026", "2026-06-20", "pagata il 05/07/2026", "Fattura fornitore", "45/2026"])
    const paid = records(sheet("Luglio")).find((r) => r["Uscita di Cassa"] === 610)!
    expect([paid.Debito, paid["Uscita Main Bank"], paid.Note, paid.Tipo]).toEqual([null, 610, "pagamento fattura 45/2026", "Pagamento fattura fornitore"])
  })

  it("mark X only on the costs of that cost centre", () => {
    const x = records(sheet("Giugno")).map((r) => [r.Descrizione, r["Spesa per Via Esempio"]]).filter(([, v]) => v)
    expect(x).toEqual([["Flat rent", "X"], ["Design tool – carta personale", "X"]])
    expect(records(sheet("Maggio")).filter((r) => r["Spesa per Via Esempio"])).toEqual([])
  })

  it("number the rows 1 to n across the workbook, with no totals row", () => {
    const numbers = buildWorkbook(data, opts).sheets.slice(1, -1).flatMap((s) => records(s).map((r) => r["Numero Transazione"]))
    expect(numbers).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13])
  })

  it("say data stimata and file mancante where they apply, and name generated descriptions in the workbook's words", () => {
    expect(row("Giugno", "Flat rent").Note).toBe("file mancante")
    const fee = row("Luglio", "Commissione bancaria")
    expect([fee.Tipo, fee["Uscita di Cassa"], fee.Note]).toEqual(["Spesa: Commissioni bancarie", 5, null])
    expect(row("Maggio", "Finanziamento soci").Tipo).toBe("Finanziamento soci")
  })

  it("start the first sheet with the balance carried in when the period starts after the accounts opened", () => {
    const later = { ...opts, from: "2026-07-01" }
    const july = records(sheet("Luglio", later))
    expect(july[0]).toMatchObject({ Descrizione: "Saldo iniziale Main Bank", "Entrata di Cassa": 8720, "Entrata Main Bank": 8720, Tipo: "Saldo iniziale", "Numero Transazione": 1 })
    expect(july[1].Descrizione).toBe("Saldo iniziale Second Bank")
    expect(buildWorkbook(data, later).sheets.map((s) => s.name)).toEqual(["Saldo", "Luglio", "Verifica"])
  })
})

describe("Documento", () => {
  const paths = zipPaths(docs())
  const withPaths = { ...opts, paths }

  it("links the first file at its zip path, and counts the others", () => {
    const cost = { ...data, expenses: data.expenses.map((e) => (e.id === "bill" ? { ...e, files: [file("a.xml"), file("b.pdf", "pdf")] } : e)) }
    const p = zipPaths(filesInPeriod(cost, { from: "2026-05-01", to: "2026-07-31" }, customerOf))
    const cell = sheet("Giugno", { ...opts, paths: p }, cost).rows.find((r) => r[2] === "Studio Rossi fattura 45/2026" && r[11] !== null)![headsIndex("Documento")] as CellObject
    expect(cell).toEqual({ v: "a.xml (+1)", link: p.get(docKey({ kind: "cost", id: "bill" }))![0] })
    expect(cell.link).toBe("costs/2026-06-20 Studio Rossi fattura 45-2026 (45-2026) (file 1 of 2).xml")
  })

  it("links a cost paid from an account too, not only the rows that move no money", () => {
    const fee = sheet("Luglio", withPaths).rows.find((r) => r[2] === "Commissione bancaria")![headsIndex("Documento")]
    expect(fee).toEqual({ v: "cost.xml", link: paths.get(docKey({ kind: "cost", id: "fee" }))![0] })
    expect(row("Giugno", "Flat rent").Documento).toBeNull()
  })

  it("uses the same path the zip does for an invoice, and writes the bare name without a zip", () => {
    const linked = sheet("Maggio", withPaths).rows.find((r) => r[2] === "Emessa fattura 1/2026 – Client Alfa")![headsIndex("Documento")]
    expect(linked).toEqual({ v: "inv.xml", link: paths.get(docKey({ kind: "invoice", id: "i1" }))![0] })
    expect(paths.get("invoice:i1")![0]).toBe("invoices/2026-05 Invoice 1-2026 (Client Alfa).xml")
    expect(row("Maggio", "Emessa fattura 1/2026 – Client Alfa").Documento).toBe("inv.xml")
  })
})

function headsIndex(h: string) {
  return heads().indexOf(h)
}

describe("Saldo", () => {
  it("holds each account's last check on or before the last day, empty when there is none", () => {
    const rows = sheet("Saldo").rows.slice(1).map((r) => r.map((c) => (c instanceof Date ? c : c !== null && typeof c === "object" ? ((c as CellObject).v instanceof Date ? day((c as CellObject).v) : (c as CellObject).v) : c)))
    expect(rows).toEqual([["Main Bank", "2026-07-31", 8005], ["Second Bank", "2026-07-20", 2700]])
    const before = sheet("Saldo", { ...opts, to: "2026-06-30" }).rows.slice(1)
    expect(before.map((r) => r.slice(1))).toEqual([[null, null], [null, null]])
  })
})

describe("Verifica", () => {
  const ver = (o = opts) => sheet("Verifica", o).rows.map((r) => r.map((c) => (c !== null && typeof c === "object" && !(c instanceof Date) ? ((c as CellObject).f ?? (c as CellObject).v) : c)))

  it("chains the month-end balances of two accounts and checks the Cassa columns", () => {
    const v = ver()
    expect(v[3]).toEqual(["Mese", "Saldo Main Bank", "Saldo Second Bank", "Saldo totale", "Entrate di Cassa", "Uscite di Cassa", "Differenza righe", "Esito"])
    expect(v[4]).toEqual(["Maggio", "SUM(Maggio!G:G)-SUM(Maggio!H:H)", "SUM(Maggio!I:I)-SUM(Maggio!J:J)", "B5+C5", "SUM(Maggio!E:E)", "SUM(Maggio!F:F)", "ROUND((E5-F5)-(D5),2)", 'IF(ABS(G5)<0.005,"OK","DA VERIFICARE")'])
    expect(v[5].slice(1, 4)).toEqual(["B5+SUM(Giugno!G:G)-SUM(Giugno!H:H)", "C5+SUM(Giugno!I:I)-SUM(Giugno!J:J)", "B6+C6"])
    expect(v[5][6]).toBe("ROUND((E6-F6)-(D6-D5),2)")
  })

  it("checks each account against the bank on the Saldo date: whole months with SUM, the date's month with SUMIFS", () => {
    const v = ver()
    expect(v[8]).toEqual(["Controllo con la banca (foglio Saldo)"])
    expect(v[9]).toEqual(["Conto", "Data", "Saldo banca", "Saldo prima nota alla data", "Differenza", "Esito"])
    expect(v[10]).toEqual([
      "Main Bank", "Saldo!B2", "Saldo!C2",
      'ROUND(SUM(Maggio!G:G)-SUM(Maggio!H:H)+SUM(Giugno!G:G)-SUM(Giugno!H:H)+SUM(Luglio!G:G)-SUM(Luglio!H:H),2)', "ROUND(C11-D11,2)", 'IF(ABS(E11)<0.005,"OK","DA VERIFICARE")',
    ])
    expect(v[11][3]).toBe('ROUND(SUM(Maggio!I:I)-SUM(Maggio!J:J)+SUM(Giugno!I:I)-SUM(Giugno!J:J)+SUMIFS(Luglio!I:I,Luglio!B:B,"<="&B12)-SUMIFS(Luglio!J:J,Luglio!B:B,"<="&B12),2)')
  })

  it("has one account's columns for one account, and ends with the notice and the day", () => {
    const v = ver({ ...opts, accountId: "second" })
    expect(v[3]).toEqual(["Mese", "Saldo Second Bank", "Saldo totale", "Entrate di Cassa", "Uscite di Cassa", "Differenza righe", "Esito"])
    expect(v[4][1]).toBe("SUM(Maggio!G:G)-SUM(Maggio!H:H)")
    expect(v.slice(-2).map((r) => r[0])).toEqual(["Registro gestionale tenuto dalla società: non è un libro contabile obbligatorio né un registro IVA.", "Generato da Alter Ego il 04/12/2026"])
  })
})

describe("the file", () => {
  it("cuts a link's display text to the 255 characters Excel allows in a formula string", async () => {
    const sheetOf = (v: string): SheetModel => ({ name: "S", rows: [[{ v, link: "a.xml" }]], widths: [10] })
    const xml = async (v: string) => strFromU8(unzipSync(await workbookBytes([sheetOf(v)]))["xl/worksheets/sheet1.xml"])
    expect(await xml("x".repeat(300))).toContain(`<f>HYPERLINK("a.xml","${"x".repeat(255)}")</f>`)
    expect(await xml("y".repeat(255))).toContain(`,"${"y".repeat(255)}")</f>`)
  })

  it("writes formulas without a leading =, hyperlinks as HYPERLINK, and colours Esito", async () => {
    const built = buildWorkbook(data, { ...opts, paths: zipPaths(docs()) })
    const zip = unzipSync(await workbookBytes(built.sheets))
    const names = Object.keys(zip).filter((k) => k.startsWith("xl/worksheets/sheet"))
    const all = names.map((k) => strFromU8(zip[k])).join("")
    expect(all).toContain('<f>HYPERLINK("invoices/2026-05 Invoice 1-2026 (Client Alfa).xml","inv.xml")</f>')
    expect(all).toContain('<f>IF(ABS(G5)&lt;0.005,"OK","DA VERIFICARE")</f>')
    expect(all.match(/<conditionalFormatting/g)?.length).toBe(4)
  })
})

/** A company of its own for the review fixes: `c` replaces the lists, the accounts are the two above unless given. */
const mk = (c: Partial<typeof company> & { collaborators?: { id: string; name: string }[] }, accounts = ACCOUNTS) => {
  const list = { invoices: [], expenses: [], movements: [], loans: [], ...c }
  return { accounts, ...list, ...bookRows({ accounts, ...list, clients: [], engagements: [] }) }
}
const aug = { ...opts, from: "2026-08-01", to: "2026-08-31" }
const flat = (o: WorkbookOptions, dt: ReturnType<typeof mk>, name: string) => records(sheet(name, o, dt))

describe("Verifica against the bank", () => {
  const verRows = (o: WorkbookOptions, dt: ReturnType<typeof mk>) => sheet("Verifica", o, dt).rows.map((r) => r.map((c) => (c !== null && typeof c === "object" && !(c instanceof Date) ? ((c as CellObject).f ?? (c as CellObject).v) : c)))

  it("says a check before the period's first month is before the period, with no balance and no difference", () => {
    const dt = mk({}, [account("main", "Main Bank", { statementBalance: 100, statementDate: d("2026-07-31") })])
    const v = verRows(aug, dt)
    expect(v[8]).toEqual(["Main Bank", "Saldo!B2", "Saldo!C2", null, null, "controllo anteriore al periodo"])
  })
})

describe("generated descriptions the app saved, in the workbook's words", () => {
  const dt = mk({
    expenses: [
      expense({ id: "sw", amount: 10, description: "Software & Tools", category: "software", date: d("2026-08-02") }),
      expense({ id: "rf", amount: -4, description: "Refund: Software & Tools", category: "software", date: d("2026-08-03") }),
      expense({ id: "typed", amount: 7, description: "Software & Tools licence for Anna", category: "software", date: d("2026-08-04") }),
    ],
    movements: [
      movement({ id: "tr", kind: "transfer", direction: "out", amount: 50, toAccountId: "second", date: d("2026-08-05"), description: "Transfer to Second Bank" }),
      movement({ id: "vat", kind: "vat", direction: "out", amount: 20, date: d("2026-08-06"), description: "VAT (F24)" }),
      movement({ id: "r1", kind: "income", direction: "in", amount: 600, date: d("2026-08-07"), description: "Rent July 2026, Room 3", rentMonth: "2026-07", rentPart: "rent", counterparty: "Mario Rossi" }),
      movement({ id: "r2", kind: "income", direction: "in", amount: 40, date: d("2026-08-08"), description: "Contribution July 2026", rentMonth: "2026-07", rentPart: "contribution" }),
      movement({ id: "own", kind: "income", direction: "in", amount: 5, date: d("2026-08-09"), description: "Rent July 2026 paid late, thanks" }),
    ],
    loans: [loan({ id: "ln", description: "Shareholder Loan", date: d("2026-08-10") }), loan({ id: "lb", description: "Shareholder Loan Repayment", direction: "from_company", amount: 20, date: d("2026-08-11") })],
  })
  const descriptions = () => flat(aug, dt, "Agosto").map((r) => r.Descrizione)

  it.each([
    "Giroconto da Main Bank a Second Bank",
    "Software",
    "Rimborso: Software",
    "IVA (F24)",
    "Affitto luglio – Mario Rossi",
    "Contributo luglio",
    "Finanziamento soci",
    "Rimborso finanziamento soci",
  ])("writes %s", (text) => {
    expect(descriptions()).toContain(text)
  })

  it("keeps what the owner typed, even when it starts like a default", () => {
    expect(descriptions()).toContain("Software & Tools licence for Anna")
    expect(descriptions()).toContain("Rent July 2026 paid late, thanks")
  })
})

describe("a rent payment saved in Italian", () => {
  // What Record Payment saves under Italiano is the workbook's own words with the year and the room; the workbook reads it like the English one.
  const dt = mk({
    // The importer reads a workbook whose cost centre column exists: one cost names the property.
    expenses: [expense({ id: "x", amount: 9, project: "Via Esempio", date: d("2026-07-02") })],
    movements: [
      movement({ id: "e1", kind: "income", direction: "in", amount: 600, date: d("2026-07-07"), description: "Rent July 2026, Room 3", rentMonth: "2026-07", rentPart: "rent", project: "Via Esempio", counterparty: "Mario Rossi" }),
      movement({ id: "i1", kind: "income", direction: "in", amount: 650, date: d("2026-07-08"), description: "Affitto luglio 2026, Camera 4", rentMonth: "2026-07", rentPart: "rent", project: "Via Esempio", counterparty: "Anna Verdi" }),
      movement({ id: "i2", kind: "income", direction: "in", amount: 40, date: d("2026-07-09"), description: "Contributo luglio 2026", rentMonth: "2026-07", rentPart: "contribution", project: "Via Esempio" }),
      movement({ id: "own", kind: "income", direction: "in", amount: 5, date: d("2026-07-10"), description: "Affitto luglio 2026 pagato in ritardo", project: "Via Esempio" }),
    ],
  })

  it("is written as the workbook's rent and contribution words, whichever language it was saved in", () => {
    expect(flat(opts, dt, "Luglio").map((r) => r.Descrizione)).toEqual(["Hosting", "Affitto luglio – Mario Rossi", "Affitto luglio – Anna Verdi", "Contributo luglio", "Affitto luglio 2026 pagato in ritardo"])
  })

  it("re-imports as rent income, in the property when the workbook names one: an export followed by an import loses nothing", async () => {
    const built = buildWorkbook(dt, opts)
    const wb = detect((await readXlsx(await workbookBytes(built.sheets))).sheets)
    const plan = planImport(wb, { accounts: [], invoices: [], expenses: [], loans: [], movements: [], clients: [], clientOf: () => null }, NO_CHOICES, english, "it")
    const rows = plan.writes.flatMap((w) => ("input" in w ? [w.input as unknown as { kind: string; direction: string; description: string; project: string | null }] : []))
    // The Italian-saved row comes back as the workbook's own "Affitto luglio – Anna Verdi", not its typed words; the contribution row is rent income in the property too.
    expect(rows.filter((r) => /affitto|contributo/i.test(r.description)).map((r) => [r.description, r.kind, r.direction, r.project])).toEqual([
      ["Affitto luglio – Mario Rossi", "income", "in", "Via Esempio"],
      ["Affitto luglio – Anna Verdi", "income", "in", "Via Esempio"],
      ["Contributo luglio", "income", "in", "Via Esempio"],
      ["Affitto luglio 2026 pagato in ritardo", "income", "in", "Via Esempio"],
    ])
  })
})

describe("a cost with no account, no card and no document", () => {
  const dt = mk({
    expenses: [
      expense({ id: "u1", amount: 80, vat: 17.6, description: "Parking", category: "travel", accountId: null, documentRef: null, date: d("2026-08-12"), project: "Via Esempio" }),
      expense({ id: "u2", amount: -30, vat: -6.6, description: "Credit from Supplier", category: "other", accountId: null, documentRef: "NC-9", date: d("2026-08-13") }),
    ],
  })
  it("is a Debito row at its date, to pay", () => {
    const r = flat(aug, dt, "Agosto").find((x) => x.Descrizione === "Parking")!
    expect([r.Debito, r.Credito, day(r.Data), r.Note, r.Tipo, r["Spesa per Via Esempio"], r.IVA]).toEqual([97.6, null, "2026-08-12", "da pagare", "Spesa: Viaggi e trasporti", "X", 17.6])
  })
  it("is a Credito row when a supplier credit note", () => {
    const r = flat(aug, dt, "Agosto").find((x) => x.Descrizione === "Credit from Supplier")!
    expect([r.Credito, r.Debito, r["Numero Fattura"], day(r.Data)]).toEqual([36.6, null, "NC-9", "2026-08-13"])
  })
})

describe("rows the accounts do not count", () => {
  const dt = mk({
    expenses: [
      expense({ id: "early", amount: 40, description: "Early cost", date: d("2026-04-20") }),
      expense({ id: "ghost", amount: 25, description: "Ghost cost", accountId: "gone", date: d("2026-06-05") }),
    ],
  })
  const from = { ...opts, from: "2026-04-01", to: "2026-06-30" }
  it("stay as rows with no money in any column, the amount and the reason in Note", () => {
    const early = flat(from, dt, "Aprile").find((r) => r.Descrizione === "Early cost")!
    expect([early.Note, early["Uscita di Cassa"], early["Uscita Main Bank"], early.Debito, early.Credito]).toEqual(["uscita 40,00; prima dell'apertura del conto", null, null, null, null])
    const ghost = flat(from, dt, "Giugno").find((r) => r.Descrizione === "Ghost cost")!
    expect([ghost.Note, ghost["Uscita di Cassa"]]).toEqual(["uscita 25,00; conto sconosciuto", null])
  })
  it("leave the balances untouched, and are not shown for another account", () => {
    const june = sheet("Giugno", from, dt)
    const money = june.rows.slice(1).flatMap((r) => r.slice(4, 10).map(val)).filter((v) => v !== null)
    expect(money).toEqual([])
    expect(flat({ ...from, accountId: "second" }, dt, "Aprile").map((r) => r.Descrizione)).toEqual([])
  })
})

describe("two accounts with one name", () => {
  const same = [account("a", "Banca"), account("b", "Banca"), account("c", "di Cassa")]
  const dt = mk({ movements: [movement({ id: "m", kind: "capital", direction: "in", amount: 100, accountId: "b", date: d("2026-08-02"), description: "Cap" })] }, same)
  it("get a column each, the second named (2), and one does not collide with Cassa", () => {
    const h = sheet("Agosto", aug, dt).rows[0].map(val)
    expect(h.slice(4, 12)).toEqual(["Entrata di Cassa", "Uscita di Cassa", "Entrata Banca", "Uscita Banca", "Entrata Banca (2)", "Uscita Banca (2)", "Entrata di Cassa (2)", "Uscita di Cassa (2)"])
    const r = flat(aug, dt, "Agosto")[0]
    expect([r["Entrata Banca"], r["Entrata Banca (2)"]]).toEqual([null, 100])
  })
  it("are checked once each in Verifica", () => {
    const v = sheet("Verifica", aug, dt).rows[3].map(val)
    expect(v.slice(0, 4)).toEqual(["Mese", "Saldo Banca", "Saldo Banca (2)", "Saldo di Cassa (2)"])
    const may = sheet("Verifica", aug, dt).rows[4].map((c) => (c as CellObject).f ?? c)
    expect(may.slice(1, 4)).toEqual(["SUM(Agosto!G:G)-SUM(Agosto!H:H)", "SUM(Agosto!I:I)-SUM(Agosto!J:J)", "SUM(Agosto!K:K)-SUM(Agosto!L:L)"])
  })
})

describe("IVA on a receipt, and the period an invoice covers", () => {
  const dt = mk({
    invoices: [
      invoice({ id: "p", number: "5/2026", yearMonth: "2026-09", fromMonth: "2026-07", paidDate: d("2026-08-10"), paidAccountId: "main" }),
    ],
  })
  it("carries the invoice's VAT on its Incasso row", () => {
    expect(flat({ ...aug, to: "2026-09-30" }, dt, "Agosto").find((r) => r.Tipo === "Incasso fattura")!.IVA).toBe(220)
  })
  it("says the months of an invoice that covers several", () => {
    const r = flat({ ...aug, to: "2026-09-30" }, dt, "Settembre").find((x) => x.Tipo === "Fattura emessa")!
    expect(r.Note).toBe("competenza luglio–settembre: data di emissione non registrata; incassata il 10/08/2026")
  })
})

describe("a collaborator's cost", () => {
  it("names the collaborator in Note, before the cost's own notes", () => {
    const dt = mk({ expenses: [expense({ id: "co", amount: 90, description: "Fee", category: "collaborators", collaboratorId: "k1", notes: "July work", date: d("2026-08-02") })], collaborators: [{ id: "k1", name: "Anna Verdi" }] })
    const r = flat(aug, dt, "Agosto")[0]
    expect(r.Note).toBe("Anna Verdi; July work")
  })
})
