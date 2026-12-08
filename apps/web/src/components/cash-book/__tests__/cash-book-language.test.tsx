/**
 * The Cash Book page in both languages, over a fixed clock (8 Oct 2026): Main Bank (checked against the bank on
 * the 7th) and Second Bank. The figures are cash-book-shell.test.tsx's; this checks the words, the dialogs' and
 * the dates' language.
 */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest"

import { LocaleProvider } from "@/components/locale-provider"
import { useSettingsStore } from "@/stores/settings-store"

import { CashBookShell } from "../cash-book-shell"

const at = new Date(2026, 4, 1)
const d = (day: string) => new Date(`${day}T00:00:00`)
const account = (o: Record<string, unknown>) => ({
  userId: "u1", openingBalance: 0, openingDate: d("2026-09-01"), statementBalance: null, statementDate: null, importRef: null, createdAt: at, updatedAt: at, ...o,
})
let seq = 0
const movement = (o: Record<string, unknown>) => ({
  id: `m${++seq}`, userId: "u1", accountId: "main", toAccountId: null, expenseId: null, description: "Row", documentRef: null, project: null,
  counterparty: null, notes: null, dateEstimated: false, importRef: null, createdAt: new Date(2026, 4, 1, 0, 0, seq), updatedAt: at, ...o,
})
const DATA: Record<string, unknown> = {
  getCompanyAccounts: [
    account({ id: "main", name: "Main Bank", openingBalance: 1000, statementBalance: 9800, statementDate: d("2026-10-07") }),
    account({ id: "second", name: "Second Bank" }),
  ],
  getCompanyMovements: [
    movement({ kind: "capital", direction: "in", amount: 2000, date: d("2026-09-10"), description: "Share capital" }),
    movement({ kind: "vat", direction: "out", amount: 220, date: d("2026-10-02"), description: "VAT Q3", documentRef: "F24 02/10" }),
  ],
}
vi.mock("@/hooks/use-auth", () => ({ useAuth: () => ({ user: { id: "u1" } }) }))
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  useSearchParams: () => new URLSearchParams(""),
  usePathname: () => "/cash-book",
}))
const calls = vi.hoisted(() => [] as [string, unknown[]][])
vi.mock("@/lib/backend", () => ({
  getBackend: () => ({
    db: new Proxy({}, { get: (_db, method) => (...args: unknown[]) => { calls.push([String(method), args]); return Promise.resolve(DATA[String(method)] ?? []) } }),
  }),
}))

beforeAll(() => vi.setSystemTime(new Date(2026, 9, 8, 12)))
afterAll(() => vi.useRealTimers())
afterEach(() => {
  cleanup()
  calls.length = 0
  useSettingsStore.setState({ language: "en" })
})

async function show(language: "en" | "it", h1: string) {
  useSettingsStore.setState({ language })
  render(
    <LocaleProvider>
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <CashBookShell />
      </QueryClientProvider>
    </LocaleProvider>,
  )
  await screen.findByRole("heading", { name: h1, level: 1 })
}
const text = (el: HTMLElement) => el.textContent!.replace(/ /g, " ")

describe.each([
  {
    language: "it" as const, h1: "Prima nota", add: "Aggiungi movimento", tabs: ["Movimenti", "Riepilogo", "Centri di costo", "Crediti, debiti e cauzioni", "Da sollecitare"],
    balance: "Saldo di oggi", month: "ottobre 2026", vatType: "IVA (F24)", weekday: "venerdì",
    owed: "I clienti ti devono", check: "Controlla saldo", checkField: "Saldo in banca", cancel: "Annulla",
    types: ["Costo", "Pagamento fattura fornitore", "IVA (F24)", "Imposte (F24)"], direction: "Direzione", amount: "Importo",
    transfer: "Giroconto", from: "Dal conto", to: "Al conto", date: "Data", saveAnother: "Salva e aggiungi un altro", saved: "Giroconto da Main Bank a Second Bank", hint: "Se vuota si salva il nome del tipo, in inglese.",
  },
  {
    language: "en" as const, h1: "Cash Book", add: "Add Movement", tabs: ["Movements", "Summary", "Cost Centres", "Owed & Held", "To Chase"],
    balance: "Balance today", month: "October 2026", vatType: "VAT (F24)", weekday: "Friday",
    owed: "Clients owe you", check: "Check Balance", checkField: "Bank Balance", cancel: "Cancel",
    types: ["Cost", "Supplier Invoice Payment", "VAT (F24)", "Tax (F24)"], direction: "Direction", amount: "Amount",
    transfer: "Transfer", from: "From Account", to: "To Account", date: "Date", saveAnother: "Save & Add Another", saved: "Transfer to Second Bank", hint: "Empty = the type's name.",
  },
])("the Cash Book page in $language", (c) => {
  it("words the heading, the tabs, the balance, the dates and the row types in the language", async () => {
    await show(c.language, c.h1)
    expect(screen.getByRole("button", { name: c.add })).toBeTruthy()
    expect(screen.getAllByRole("tab").map((t) => text(t).replace(/\s*\d+$/, ""))).toEqual(c.tabs)
    expect(screen.getByRole("heading", { name: c.balance })).toBeTruthy()
    expect(screen.getAllByText(c.owed).length).toBeGreaterThan(0)
    expect(screen.getByText(c.month)).toBeTruthy()
    expect(screen.getAllByText(c.vatType).length).toBeGreaterThan(0)
    expect(screen.getAllByText(c.weekday, { exact: false }).length).toBeGreaterThan(0)
  })

  it("opens Add Movement in the language, its types and fields included", async () => {
    await show(c.language, c.h1)
    fireEvent.click(screen.getByRole("button", { name: c.add }))
    const dialog = await screen.findByRole("dialog", { name: c.add })
    expect(within(dialog).getByRole("group", { name: c.direction })).toBeTruthy()
    expect(within(dialog).getAllByText(c.amount, { exact: false }).length).toBeGreaterThan(0)
    fireEvent.keyDown(within(dialog).getAllByRole("combobox")[0], { key: "Enter" })
    expect((await screen.findAllByRole("option")).slice(0, 4).map((o) => text(o))).toEqual(c.types)
  })

  it("saves a blank description in the language in use, and shows that default as the placeholder", async () => {
    await show(c.language, c.h1)
    fireEvent.click(screen.getByRole("button", { name: c.add }))
    const dialog = await screen.findByRole("dialog", { name: c.add })
    fireEvent.click(within(dialog).getByRole("button", { name: c.transfer }))
    fireEvent.change(within(dialog).getByLabelText(c.amount, { exact: false }), { target: { value: "500" } })
    fireEvent.change(within(dialog).getByLabelText(c.date), { target: { value: "2026-10-06" } })
    for (const [label, option] of [[c.from, "Main Bank"], [c.to, "Second Bank"]]) {
      fireEvent.keyDown(within(dialog).getByRole("combobox", { name: label }), { key: "Enter" })
      fireEvent.keyDown(await screen.findByRole("option", { name: option }), { key: "Enter" })
    }
    expect(within(dialog).getByPlaceholderText(c.saved)).toBeTruthy()
    expect(within(dialog).queryByText(c.hint)).toBeNull()
    fireEvent.click(within(dialog).getByRole("button", { name: c.saveAnother }))
    await waitFor(() => expect(calls.filter(([m]) => m === "createCompanyMovement")).toHaveLength(1))
    expect(calls.find(([m]) => m === "createCompanyMovement")![1][1]).toMatchObject({ kind: "transfer", description: c.saved })
  })

  it("opens Check Balance in the language", async () => {
    await show(c.language, c.h1)
    fireEvent.click(screen.getAllByRole("button", { name: c.check })[0])
    const dialog = await screen.findByRole("dialog", { name: c.check })
    expect(within(dialog).getAllByText(c.checkField, { exact: false }).length).toBeGreaterThan(0)
    expect(within(dialog).getByRole("button", { name: c.cancel })).toBeTruthy()
  })
})
