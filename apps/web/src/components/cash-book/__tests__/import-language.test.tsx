/**
 * Import Excel in both languages, over the synthetic workbook of import-dialog.test.tsx: the dialog's own words,
 * what the plan says of the file (counts, the check, the problems) and the errors of a file it can't read.
 */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react"
import { afterEach, describe, expect, it, vi } from "vitest"

import { LocaleProvider } from "@/components/locale-provider"
import { primaNotaWorkbook, SYNTHETIC_BOOK } from "@/lib/__tests__/helpers/prima-nota-workbook"
import { useSettingsStore } from "@/stores/settings-store"

import { ImportDialog } from "../import-dialog"

import type { AppData } from "@/lib/prima-nota"
import type { Invoice } from "@/types"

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

afterEach(() => {
  cleanup()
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
    problem: "Inserisci l'importo di ogni parte (nessuna può essere 0).", check: "Controllo", matches: "Main Bank: coincide con 4.088,00 € il 05/08/2026", importButton: "Importa",
  },
  {
    language: "en" as const, title: "Import Excel", file: "Workbook (.xlsx)", cancel: "Cancel", bad: "This is not an .xlsx file (no zip directory found).",
    summary: "What's in the File", sheets: "43 rows on 4 month sheets", willDo: /What Import will do: Create 2 accounts, write \d+ costs, loans and movements, mark 4 invoices paid into an account/,
    written: "Written to the App", transfers: "Transfers between accounts2", off: "Import is off until you decide 9 rows.", accept: "Accept All Suggestions",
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
})
