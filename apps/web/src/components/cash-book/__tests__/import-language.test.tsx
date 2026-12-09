/**
 * Import Excel in both languages, over the synthetic workbook of import-dialog.test.tsx: the dialog's own words,
 * what the plan says of the file (counts, the check, the problems) and the errors of a file it can't read.
 */
import { setAppLanguage } from "@alter-ego/kernel/locale"
import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react"
import { createTranslator } from "next-intl"
import { afterEach, describe, expect, it, vi } from "vitest"

import { LocaleProvider } from "@/components/locale-provider"
import { primaNotaWorkbook, SYNTHETIC_BOOK } from "@/lib/__tests__/helpers/prima-nota-workbook"
import { detect, planImport } from "@/lib/prima-nota"
import { readXlsx } from "@/lib/xlsx"
import { catalogs } from "@/messages"
import { useSettingsStore } from "@/stores/settings-store"

import { ImportDialog } from "../import-dialog"

import type { AppData } from "@/lib/prima-nota"
import type { Translator } from "@/lib/translate"
import type { CompanyExpense, Invoice } from "@/types"

const stamp = { userId: "u1", createdAt: new Date(2026, 0, 1), updatedAt: new Date(2026, 0, 1) }
const invoice = (o: Partial<Invoice> & Pick<Invoice, "id" | "number" | "amount" | "vat" | "clientId">): Invoice => ({
  engagementId: null, fromMonth: null, yearMonth: "2026-06", dueDate: null, paidDate: null, paidAccountId: null, files: [], ...stamp, ...o,
})
const APP: AppData = {
  accounts: [],
  invoices: [
    invoice({ id: "i1", clientId: "c1", number: "101/2026", amount: 1000, vat: 220 }),
    invoice({ id: "i2", clientId: "c2", number: "102/2026", amount: 2000, vat: 0 }),
    invoice({ id: "cn2", clientId: "c2", number: "NC 101/2026", amount: -2000, vat: 0 }),
    invoice({ id: "i3", clientId: "c2", number: "103/2026", amount: 2000, vat: 0 }),
    invoice({ id: "i5", clientId: "c1", number: "105/2026", amount: 500, vat: 110 }),
  ],
  expenses: [],
  loans: [],
  movements: [],
  clients: [
    { id: "c1", name: "Acme Ltd" },
    { id: "c2", name: "Beta Srl" },
    { id: "c3", name: "Gamma Spa" },
  ],
  clientOf: (i) => i.clientId,
}


vi.mock("@/lib/backend", () => ({ getBackend: () => ({ db: {} }) }))
const downloadCsv = vi.fn()
vi.mock("@/lib/export", async (actual) => ({ ...(await actual<Record<string, unknown>>()), downloadCsv: (...a: unknown[]) => downloadCsv(...a) }))

afterEach(() => {
  cleanup()
  downloadCsv.mockReset()
  useSettingsStore.setState({ language: "en" })
})

const READ = { timeout: 5000 }
async function open(language: "en" | "it", title: string) {
  useSettingsStore.setState({ language })
  render(
    <LocaleProvider>
      <QueryClientProvider client={new QueryClient()}>
        <ImportDialog userId="u1" open onOpenChange={() => {}} data={APP} onUndo={() => {}} />
      </QueryClientProvider>
    </LocaleProvider>,
  )
  return screen.findByRole("dialog", { name: title })
}
const choose = (dialog: HTMLElement, label: string, bytes: Uint8Array) =>
  fireEvent.change(within(dialog).getByLabelText(label), { target: { files: [new File([bytes as BlobPart], "synthetic.xlsx")] } })

describe.each([
  {
    language: "it" as const, title: "Importa Excel", file: "Cartella di lavoro (.xlsx)", cancel: "Annulla", bad: "Questo non è un file .xlsx (nessuna directory zip trovata).",
    summary: "Cosa c'è nel file", sheets: "43 righe su 4 fogli mensili", willDo: /Cosa farà Importa: Crea 2 conti, scrive \d+ costi, finanziamenti e movimenti, segna 4 fatture pagate su un conto/,
    written: "Scritto nell'app", transfers: "Giroconti tra conti2", off: "Importa resta disattivato finché non decidi 9 righe.", accept: "Accetta tutti i suggerimenti",
    reportButton: "Scarica rapporto", reportHead: ["Report dell'importazione della prima nota", "File: synthetic.xlsx", "Non ancora importato: cosa farebbe Importa adesso.", "", "Controllo"],
    problem: "Inserisci l'importo di ogni parte (nessuna può essere 0).", check: "Controllo", matches: "Main Bank: coincide con 4.088,00 € il 05/08/2026", importButton: "Importa",
  },
  {
    language: "en" as const, title: "Import Excel", file: "Workbook (.xlsx)", cancel: "Cancel", bad: "This is not an .xlsx file (no zip directory found).",
    summary: "What's in the File", sheets: "43 rows on 4 month sheets", willDo: /What Import will do: Create 2 accounts, write \d+ costs, loans and movements, mark 4 invoices paid into an account/,
    written: "Written to the App", transfers: "Transfers between accounts2", off: "Import is off until you decide 9 rows.", accept: "Accept All Suggestions",
    reportButton: "Download Report", reportHead: ["Prima nota import report", "File: synthetic.xlsx", "Not imported yet: what Import would do now.", "", "Check"],
    problem: "Enter every part's amount (none can be 0).", check: "Check", matches: "Main Bank: matches €4,088.00 on 05/08/2026", importButton: "Import",
  },
])("Import Excel in $language", (c) => {
  it("says a file it can't read in the language", async () => {
    const dialog = await open(c.language, c.title)
    expect(within(dialog).getByRole("button", { name: c.cancel })).toBeTruthy()
    choose(dialog, c.file, new TextEncoder().encode("Name;Amount\nRent;12"))
    expect((await within(dialog).findByRole("alert", {}, READ)).textContent).toBe(c.bad)
  })

  it("words the file's summary, what Import will do, the decisions, their problems and the check in the language", async () => {
    const dialog = await open(c.language, c.title)
    choose(dialog, c.file, primaNotaWorkbook(SYNTHETIC_BOOK))
    const summary = await within(dialog).findByRole("region", { name: c.summary }, READ)
    expect(summary.textContent).toContain(c.sheets)
    expect(summary.textContent).toMatch(c.willDo)
    expect(within(summary).getByRole("list", { name: c.written }).textContent).toContain(c.transfers)
    expect(within(dialog).getByRole("button", { name: c.importButton })).toBeDisabled()
    expect(within(dialog).getByRole("status").textContent).toBe(c.off)
    fireEvent.click(within(dialog).getByRole("button", { name: c.accept }))
    expect(within(dialog).getAllByText(c.problem).length).toBe(1)
    expect(within(within(dialog).getByRole("list", { name: c.check })).getByText(c.matches)).toBeTruthy()
  })

  it("heads the downloadable report in the language", async () => {
    const dialog = await open(c.language, c.title)
    choose(dialog, c.file, primaNotaWorkbook(SYNTHETIC_BOOK))
    const summary = await within(dialog).findByRole("region", { name: c.summary }, READ)
    fireEvent.click(within(summary).getByRole("button", { name: c.reportButton }))
    expect(downloadCsv.mock.calls[0][0].split("\n").slice(0, 5)).toEqual(c.reportHead)
  })
})

const monitor: CompanyExpense = {
  id: "e1", description: "Monitor", category: "office_supplies", amount: 200, date: new Date(2026, 4, 20), isRecurring: false,
  recurrenceMonths: null, notes: "Bought for the office", accountId: null, paidByOwner: false, vat: null, documentRef: "R-9", project: null,
  recurringExpenseId: null, dateEstimated: false, importRef: null, collaboratorId: null, engagementId: null, forMonth: null, files: [], ...stamp,
}

describe.each([
  {
    language: "it" as const,
    capital: "Il capitale sociale non è né un ricavo né un finanziamento: conferma che è capitale.",
    missing: "La fattura 103/2026 non è nell'app. Creala, pagata su Main Bank, oppure registra il denaro senza fattura (il Piano non lo conta di nuovo).",
    options: ["Crea la fattura 103/2026", "Incasso del cliente senza fattura"],
    flag: "La cartella di lavoro dice “erroneamente”: controlla cos'è prima che entri.",
    details: ["categoria Cancelleria", "IVA non indicata", "documento R-9"],
    report: [
      "Conti",
      "- Main Bank: creato, saldo di apertura 0,00 € il 01/05/2026.",
      "- Main Bank: saldo in banca 4.088,00 € il 05/08/2026, dal foglio Saldo.",
      "Righe già nell'app, sostituite da quelle della cartella di lavoro (i loro dati, da ripristinare a mano se serve)",
      "- Costo “Monitor”, 20/05/2026, 200,00 €, categoria Cancelleria, IVA non indicata, documento R-9, note: Bought for the office. Sostituito da Maggio, riga 6, nel giorno dell'app 20/05/2026.",
      "Date stimate: il 1° del mese, segnate con ~ (correggile da Da sollecitare)",
      "- Maggio, riga 2, Finanziamento Soci: ~01/05/2026.",
      "Documenti mancanti",
      "- Maggio, riga 3, Commissione Main Bank.",
      "Fatture",
      "- Giugno, riga 4: la fattura 102/2026 risulta da incassare: aggiungi la sua nota di credito in Fatture, poi segnala come pagata per compensazione.",
      "- Numeri di fattura mancanti nella cartella di lavoro: 104/2026.",
      "Righe senza importo, non importate",
      "- Luglio, riga 18, Movimento rimosso.",
    ],
  },
  {
    language: "en" as const,
    capital: "Share capital is neither income nor a loan: confirm it is capital.",
    missing: "Invoice 103/2026 is not in the app. Create it, paid into Main Bank, or record the money without an invoice (the Plan doesn't count it again).",
    options: ["Create Invoice 103/2026", "Client Payment Without Invoice"],
    flag: "The workbook says “erroneamente”: check what it is before it goes in.",
    details: ["category Office Supplies", "VAT not stated", "document R-9"],
    report: [
      "Accounts",
      "- Main Bank: created, opening balance €0.00 on 01/05/2026.",
      "- Main Bank: bank balance €4,088.00 on 05/08/2026, from the Saldo sheet.",
      "Rows already in the app, replaced by the workbook's (their data, to restore by hand if needed)",
      "- Cost “Monitor”, 20/05/2026, €200.00, category Office Supplies, VAT not stated, document R-9, notes: Bought for the office. Replaced by Maggio, row 6, on the app's 20/05/2026.",
      "Estimated dates: the 1st of the month, marked ~ (fix them from To Chase)",
      "- Maggio, row 2, Finanziamento Soci: ~01/05/2026.",
      "Missing documents",
      "- Maggio, row 3, Commissione Main Bank.",
      "Invoices",
      "- Giugno, row 4: invoice 102/2026 reads as owed: add its credit note on Invoices, then mark it paid as an offset.",
      "- Invoice numbers missing from the workbook: 104/2026.",
      "Rows with no amount, not imported",
      "- Luglio, row 18, Movimento rimosso.",
    ],
  },
])("The import plan's own sentences in $language", (c) => {
  // The money and dates are formatted in the app's language, which the provider sets: set it as it does.
  afterEach(() => setAppLanguage("en"))
  const plan = async () => {
    setAppLanguage(c.language)
    const t = createTranslator({ locale: c.language, messages: catalogs[c.language] }) as unknown as Translator
    const wb = detect((await readXlsx(primaNotaWorkbook(SYNTHETIC_BOOK))).sheets)
    return planImport(wb, { ...APP, invoices: APP.invoices.slice(0, 2), expenses: [monitor], clients: [APP.clients[0]] }, undefined, t)
  }

  it("words a review card's explanation and its options", async () => {
    const { review } = await plan()
    const why = (id: string) => review.find((r) => r.id === id)!
    expect(why("2026:Maggio!4").why).toBe(c.capital)
    expect(why("2026:Giugno!7").why).toBe(c.missing)
    expect(why("2026:Giugno!7").options.map((o) => o.label)).toEqual(c.options)
    expect(why("2026:Luglio!14").why).toBe(c.flag)
  })

  it("words what an overlapping row holds, and the downloadable report", async () => {
    const { overlaps, report } = await plan()
    expect(overlaps.map((o) => o.existing.details)).toEqual([c.details])
    const lines = report.replaceAll("\u00a0", " ").split("\n") // the euro sign is set off by a no-break space
    expect(c.report.filter((l) => !lines.includes(l))).toEqual([])
  })
})

describe.each([
  { language: "it" as const, saved: "Giroconto da Main Bank a Second Bank" },
  { language: "en" as const, saved: "Transfer to Second Bank" },
])("A transfer row with no description in $language", (c) => {
  it("is saved with the default of the language in use, the words the workbook writes", async () => {
    const t = createTranslator({ locale: c.language, messages: catalogs[c.language] }) as unknown as Translator
    const book = { ...SYNTHETIC_BOOK, months: SYNTHETIC_BOOK.months.map((m) => (m.name === "Maggio" ? { ...m, rows: [...m.rows, { b: "", money: { "Main Bank": -50, "Second Bank": 50 }, transfer: true }] } : m)) }
    const wb = detect((await readXlsx(primaNotaWorkbook(book))).sheets)
    const transfers = planImport(wb, APP, undefined, t, c.language).writes.filter((w) => w.op === "movement" && w.input.kind === "transfer" && w.input.amount === 50)
    expect(transfers.map((w) => (w.op === "movement" ? w.input.description : null))).toEqual([c.saved])
  })
})
