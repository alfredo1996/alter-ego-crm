/**
 * The Personal Finance pages in both languages, one block per area. The figures and flows are each page's own
 * English tests; this checks the words: the heading and the main action, a dialog, a toast and an empty state,
 * with the Italian present and the English gone, and the money's and the dates' language.
 */
import { cleanup, fireEvent, screen, waitFor } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { clearMockFinance, mockFinance } from "../adapter-mock"
import { ChartTimeRangeSelector } from "../components/charts/chart-time-range-selector"
import { ConfirmDeleteDialog } from "../components/confirm-delete-dialog"
import { DashboardShell } from "../components/dashboard/dashboard-shell"
import { QuickAddFab } from "../components/quick-add-fab"
import { FinancePreferenceRows } from "../settings"
import { plain, showIn } from "./helpers/language"

const toast = vi.fn()
vi.mock("@alter-ego/ui/use-toast", () => ({ useToast: () => ({ toast }) }))
vi.mock("../host", async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  useAuth: () => ({ user: { id: "u1", displayName: "Elena" } }),
  getBackend: () => ({ db: mockFinance }),
}))
vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: vi.fn(), push: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
  usePathname: () => "/dashboard",
}))

beforeEach(() => {
  localStorage.clear()
  clearMockFinance()
  toast.mockClear()
})
afterEach(cleanup)

describe("shared components", () => {
  it.each([
    { lang: "it" as const, fab: "Nuova transazione", del: "Elimina", cancel: "Annulla", pending: "Eliminazione...", range: "Periodo", all: "Tutto", clear: "Annulla zoom" },
    { lang: "en" as const, fab: "New Transaction", del: "Delete", cancel: "Cancel", pending: "Deleting...", range: "Range", all: "All", clear: "Clear zoom" },
  ])("read $lang: the phone's New Transaction, a delete dialog's buttons and the chart's range", ({ lang, fab, del, cancel, pending, range, all, clear }) => {
    showIn(lang, (
      <>
        <QuickAddFab />
        <ChartTimeRangeSelector value="All" onChange={() => {}} hasBrush onClearBrush={() => {}} />
      </>
    ))
    expect(screen.getByRole("button", { name: fab })).toBeInTheDocument()
    expect(screen.getByRole("group", { name: range })).toBeInTheDocument()
    expect(screen.getByText(all)).toBeInTheDocument()
    expect(screen.getByRole("button", { name: clear })).toBeInTheDocument()
    if (lang === "it") for (const gone of ["New Transaction", "Range", "Clear zoom", "All"]) expect(screen.queryByText(gone)).toBeNull()
    cleanup()
    showIn(lang, <ConfirmDeleteDialog open onOpenChange={() => {}} title="T" description="D" onConfirm={() => {}} isPending={false} />)
    expect(screen.getByRole("button", { name: del })).toBeInTheDocument()
    expect(screen.getByRole("button", { name: cancel })).toBeInTheDocument()
    cleanup()
    showIn(lang, <ConfirmDeleteDialog open onOpenChange={() => {}} title="T" description="D" onConfirm={() => {}} isPending />)
    expect(screen.getByRole("button", { name: pending })).toBeDisabled()
  })
})

describe("settings: one language control", () => {
  it.each(["it", "en"] as const)("%s: finance keeps the currency row and drops Language and Format", (lang) => {
    showIn(lang, <FinancePreferenceRows />)
    expect(screen.getByText(lang === "it" ? "Valuta" : "Currency")).toBeInTheDocument()
    expect(screen.queryByText("Language and Format")).toBeNull()
    expect(screen.queryByText("Lingua e formato")).toBeNull()
    expect(screen.queryByRole("combobox", { name: /format|formato/i })).toBeNull()
  })
})

describe("Dashboard", () => {
  it.each([
    { lang: "it" as const, title: "Inizia con Alter Ego", add: "Aggiungi il tuo primo conto", action: "Nuova transazione", sub: /^Bentornato, Elena · /, gone: ["Get started with Alter Ego", "Welcome back"] },
    { lang: "en" as const, title: "Get started with Alter Ego", add: "Add Your First Account", action: "New Transaction", sub: /^Welcome back, Elena · /, gone: ["Inizia con Alter Ego"] },
  ])("$lang: an empty dashboard asks for the first account", async ({ lang, title, add, action, sub, gone }) => {
    showIn(lang, <DashboardShell />)
    expect(await screen.findByRole("heading", { name: "Dashboard" })).toBeInTheDocument()
    expect(screen.getByText(title)).toBeInTheDocument()
    expect(screen.getByRole("button", { name: add })).toBeInTheDocument()
    expect(screen.getByRole("button", { name: action })).toBeInTheDocument()
    expect(screen.getByText(sub)).toBeInTheDocument()
    for (const g of gone) expect(screen.queryByText(g)).toBeNull()
  })

  async function seed() {
    const db = mockFinance
    const account = await db.createAccount("u1", { name: "Everyday", type: "checking", currency: "USD", balance: 1000 })
    await db.createTransaction("u1", { accountId: account.id, type: "expense", amount: 20, currency: "USD", description: "Beans", date: new Date() })
    await db.createBudget("u1", { name: "Zero", amount: 0, currency: "USD", period: "monthly" })
    const due = new Date()
    due.setDate(due.getDate() + 3)
    await db.createRecurringTransaction("u1", {
      accountId: account.id, type: "expense", amount: 30, currency: "USD", description: "Gym", frequency: "monthly", interval: 1, startDate: due, nextDueDate: due, isActive: true,
    } as never)
    await db.createSavingsGoal("u1", { name: "Holiday", targetAmount: 500, currentAmount: 100, currency: "USD", isCompleted: false } as never)
  }

  it.each([
    {
      lang: "it" as const,
      headings: ["Conti", "Spesa per categoria", "Attività recente", "Budget", "Bollette in arrivo", "Obiettivi"],
      stats: ["Patrimonio netto", "Entrate del mese", "Uscite del mese", "Tasso di risparmio"],
      lines: ["1 transazione senza categoria nelle attività recenti", "Tra 3 giorni", "Categorizza", "Data", "Descrizione", "Categoria", "Importo", "Senza categoria"],
      gone: ["Net worth", "Upcoming Bills", "Recent Activity", "Savings rate", "Uncategorized", "uncategorized", "View all"],
      money: "980,00",
      toast: { title: "Budget superato", description: "“Zero” ha superato il limite." },
    },
    {
      lang: "en" as const,
      headings: ["Accounts", "Spending by Category", "Recent Activity", "Budgets", "Upcoming Bills", "Goals"],
      stats: ["Net worth", "This month in", "This month out", "Savings rate"],
      lines: ["1 uncategorized transaction in recent activity", "In 3 days", "Categorize", "Date", "Description", "Category", "Amount", "Uncategorized"],
      gone: ["Patrimonio netto", "Bollette in arrivo", "Attività recente", "Tasso di risparmio", "Senza categoria"],
      money: "980.00",
      toast: { title: "Budget exceeded", description: '"Zero" has exceeded its limit.' },
    },
  ])("$lang: the cards, the figures, the money and the budget alert", async ({ lang, headings, stats, lines, gone, money, toast: expected }) => {
    await seed()
    showIn(lang, <DashboardShell />)
    for (const h of headings) expect(await screen.findByRole("heading", { name: h })).toBeInTheDocument()
    for (const s of stats) expect(screen.getByText(s)).toBeInTheDocument()
    for (const l of lines) expect(screen.getAllByText((_, el) => plain(el?.textContent ?? "").includes(l)).length).toBeGreaterThan(0)
    for (const g of gone) expect(screen.queryByText((_, el) => el?.children.length === 0 && plain(el.textContent).includes(g))).toBeNull()
    expect(screen.getAllByText((_, el) => el?.children.length === 0 && plain(el.textContent).includes(money)).length).toBeGreaterThan(0)
    await waitFor(() => expect(toast).toHaveBeenCalledWith(expect.objectContaining(expected)))
  })

  it("Italian: the empty state opens the New Account dialog in Italian", async () => {
    showIn("it", <DashboardShell />)
    fireEvent.click(await screen.findByRole("button", { name: "Aggiungi il tuo primo conto" }))
    expect(await screen.findByRole("dialog")).toBeInTheDocument()
  })
})
