/**
 * The Personal Finance pages in both languages, one block per area. The figures and flows are each page's own
 * English tests; this checks the words: the heading and the main action, a dialog, a toast and an empty state,
 * with the Italian present and the English gone, and the money's and the dates' language.
 */
import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { clearMockFinance, mockFinance } from "../adapter-mock"
import { plain, showIn } from "./helpers/language"
import { AccountDetailShell } from "../components/accounts/account-detail-shell"
import { AccountsShell } from "../components/accounts/accounts-shell"
import { LoanBucketsCard } from "../components/accounts/loan-buckets-card"
import { ChartTimeRangeSelector } from "../components/charts/chart-time-range-selector"
import { ConfirmDeleteDialog } from "../components/confirm-delete-dialog"
import { DashboardShell } from "../components/dashboard/dashboard-shell"
import { QuickAddFab } from "../components/quick-add-fab"
import { ImportDialog } from "../components/transactions/import-dialog"
import { MMImportDialog } from "../components/transactions/mm-import-dialog"
import { NewTransactionDialog } from "../components/transactions/new-transaction-dialog"
import { TransactionExportDialog } from "../components/transactions/transaction-export-dialog"
import { TransactionFormDialog } from "../components/transactions/transaction-form-dialog"
import { TransactionsShell } from "../components/transactions/transactions-shell"
import { FinancePreferenceRows } from "../settings"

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
      headings: ["Conti", "Spesa per categoria", "Movimenti recenti", "Budget", "Bollette in arrivo", "Obiettivi"],
      stats: ["Patrimonio netto", "Entrate del mese", "Uscite del mese", "Tasso di risparmio"],
      lines: ["1 transazione senza categoria nei movimenti recenti", "Tra 3 giorni", "Categorizza", "Data", "Descrizione", "Categoria", "Importo", "Senza categoria"],
      gone: ["Net worth", "Upcoming Bills", "Recent Activity", "Attività recente", "Savings rate", "Uncategorized", "uncategorized", "View all"],
      money: "980,00",
      toast: { title: "Budget superato", description: "“Zero” ha superato il limite." },
    },
    {
      lang: "en" as const,
      headings: ["Accounts", "Spending by Category", "Recent Activity", "Budgets", "Upcoming Bills", "Goals"],
      stats: ["Net worth", "This month in", "This month out", "Savings rate"],
      lines: ["1 uncategorized transaction in recent activity", "In 3 days", "Categorize", "Date", "Description", "Category", "Amount", "Uncategorized"],
      gone: ["Patrimonio netto", "Bollette in arrivo", "Movimenti recenti", "Tasso di risparmio", "Senza categoria"],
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

describe("Accounts", () => {
  it.each([
    { lang: "it" as const, name: "Senza nome", gone: "Unnamed" },
    { lang: "en" as const, name: "Unnamed", gone: "Senza nome" },
  ])(": a loan bucket with no description is ", ({ lang, name, gone }) => {
    const row = { id: "t1", userId: "u1", accountId: "bank", type: "transfer", amount: 50, currency: "EUR", description: " ", transferToAccountId: "loan", date: new Date(2026, 0, 1) }
    showIn(lang, <LoanBucketsCard account={{ id: "loan", type: "loan", currency: "EUR" }} transactions={[row] as never} format={(n) => String(n)} />)
    expect(screen.getByRole("link", { name })).toBeInTheDocument()
    expect(screen.queryByText(gone)).toBeNull()
  })

  async function seed() {
    const db = mockFinance
    const everyday = await db.createAccount("u1", { name: "Everyday", type: "checking", currency: "USD", balance: 100 })
    await db.createAccount("u1", { name: "Visa", type: "credit_card", currency: "USD", balance: 0 })
    const old = await db.createAccount("u1", { name: "Old", type: "savings", currency: "USD", balance: 0 })
    await db.updateAccount("u1", old.id, { isArchived: true })
    await db.createTransaction("u1", { accountId: everyday.id, type: "expense", amount: 20, currency: "USD", description: "Beans", date: new Date() })
    return everyday
  }

  it.each([
    {
      lang: "it" as const, title: "Conti", newAccount: "Nuovo conto", newTx: "Nuova transazione", sub: "su 2 conti", toolbar: /Possiedi .* · devi /,
      tabs: ["Tutti", "Banca", "Carte", "Archiviati"], tabsLabel: "Tipo di conto", card: ["Conto corrente", "Carta di credito", "Attività", "Ultima attività", "Ancora nessuna attività"],
      gone: ["Checking", "Credit Card", "Asset", "Last activity", "No activity yet", "You own", "across"],
    },
    {
      lang: "en" as const, title: "Accounts", newAccount: "New Account", newTx: "New Transaction", sub: "across 2 accounts", toolbar: /You own .* · you owe /,
      tabs: ["All", "Bank", "Cards", "Archived"], tabsLabel: "Account type", card: ["Checking", "Credit Card", "Asset", "Last activity", "No activity yet"],
      gone: ["Conto corrente", "Possiedi", "Archiviato"],
    },
  ])("$lang: the list, its tabs, cards and totals", async ({ lang, title, newAccount, newTx, sub, toolbar, tabs, tabsLabel, card, gone }) => {
    await seed()
    showIn(lang, <AccountsShell />)
    expect(await screen.findByRole("heading", { name: title })).toBeInTheDocument()
    expect(screen.getByRole("button", { name: newAccount })).toBeInTheDocument()
    expect(screen.getByRole("button", { name: newTx })).toBeInTheDocument()
    expect(screen.getByText((_, el) => Array.from(el?.childNodes ?? []).some((n) => n.nodeType === 3 && plain(n.textContent).includes(` ${sub}`)))).toBeInTheDocument()
    expect(screen.getByText((_, el) => el?.tagName === "P" && toolbar.test(plain(el.textContent)))).toBeInTheDocument()
    const list = screen.getByRole("tablist", { name: tabsLabel })
    for (const tab of tabs) expect(within(list).getByRole("tab", { name: new RegExp(`^${tab}`) })).toBeInTheDocument()
    for (const c of card) await waitFor(() => expect(screen.getAllByText((_, el) => el?.children.length === 0 && plain(el.textContent).includes(c)).length).toBeGreaterThan(0))
    for (const g of gone) expect(screen.queryByText((_, el) => el?.children.length === 0 && plain(el.textContent).includes(g))).toBeNull()
    fireEvent.mouseDown(within(list).getByRole("tab", { name: /^(Archiviati|Archived)/ }))
    fireEvent.click(within(list).getByRole("tab", { name: /^(Archiviati|Archived)/ }))
    expect(await screen.findByText(lang === "it" ? "Archiviato" : "Archived", { selector: "span" })).toBeInTheDocument()
  })

  it("Italian: the empty list, the form with its error, the delete dialog and the archive toast", async () => {
    showIn("it", <AccountsShell />)
    expect(await screen.findByText("Ancora nessun conto. Crea il tuo primo conto per iniziare.")).toBeInTheDocument()
    fireEvent.click(screen.getByRole("button", { name: "Nuovo conto" }))
    const form = await screen.findByRole("dialog", { name: "Nuovo conto" })
    expect(within(form).getByText("Aggiungi un nuovo conto finanziario.")).toBeInTheDocument()
    for (const label of ["Nome", "Tipo", "Conta come", "Valuta", "Saldo iniziale"]) expect(within(form).getByText(label)).toBeInTheDocument()
    expect(within(form).getByPlaceholderText("es. Conto corrente principale")).toBeInTheDocument()
    fireEvent.click(within(form).getByRole("button", { name: "Crea conto" }))
    expect(await within(form).findByText("Il nome del conto è obbligatorio")).toBeInTheDocument()
    expect(within(form).queryByText("Account name is required")).toBeNull()
    cleanup()
    clearMockFinance()

    await seed()
    showIn("it", <AccountsShell />)
    fireEvent.pointerDown(await screen.findByRole("button", { name: "Azioni per Everyday" }), { button: 0, ctrlKey: false })
    fireEvent.click(await screen.findByRole("menuitem", { name: "Archivia" }))
    await waitFor(() => expect(toast).toHaveBeenCalledWith(expect.objectContaining({ title: "Sposta il saldo prima di archiviare" })))
    fireEvent.pointerDown(screen.getByRole("button", { name: "Azioni per Visa" }), { button: 0, ctrlKey: false })
    fireEvent.click(await screen.findByRole("menuitem", { name: "Elimina" }))
    const del = await screen.findByRole("alertdialog", { name: "Elimina conto" })
    expect(del).toHaveTextContent("Eliminare il conto “Visa”? Si può eliminare solo un conto senza transazioni; per chiudere uno con storico, archivialo. L'operazione non si può annullare.")
    expect(within(del).getByRole("button", { name: "Annulla" })).toBeInTheDocument()
  })

  it.each([
    { lang: "it" as const, back: "Conti", edit: "Modifica dettagli", chart: "Andamento del saldo", cards: ["Entrate del mese", "Uscite del mese", "1 pagamento. novembre: "], list: "Transazioni", all: "Vedi tutte in Transazioni", bal: "Saldo" },
    { lang: "en" as const, back: "Accounts", edit: "Edit Details", chart: "Balance Over Time", cards: ["In this month", "Out this month", "1 payment. November: "], list: "Transactions", all: "View all in Transactions", bal: "Balance" },
  ])("$lang: an account's page", async ({ lang, back, edit, chart, cards, list, all, bal }) => {
    vi.setSystemTime(new Date(2026, 11, 14))
    const acc = await seed()
    showIn(lang, <AccountDetailShell accountId={acc.id} />)
    expect(await screen.findByRole("heading", { name: "Everyday" })).toBeInTheDocument()
    // The kit words the breadcrumb ("Back to"); the finance part is the label.
    expect(screen.getByRole("link", { name: new RegExp(`${back}$`) })).toBeInTheDocument()
    expect(screen.getByRole("button", { name: edit })).toBeInTheDocument()
    expect(screen.getByRole("heading", { name: chart })).toBeInTheDocument()
    for (const c of cards) expect(screen.getByText((_, el) => plain(el?.textContent ?? "").includes(c) && el?.children.length === 0)).toBeInTheDocument()
    expect(screen.getByRole("heading", { name: list })).toBeInTheDocument()
    expect(screen.getByText(bal)).toBeInTheDocument()
    expect(screen.getByRole("link", { name: all })).toBeInTheDocument()
    expect(screen.getByRole("img", { name: lang === "it" ? /^Saldo da .* a .*, minimo .* a / : /^Balance from .* to .*, lowest .* in / })).toBeInTheDocument()
    vi.useRealTimers()
  })

  it("Italian: a missing account says so", async () => {
    showIn("it", <AccountDetailShell accountId="nope" />)
    expect(await screen.findByText("Conto non trovato.")).toBeInTheDocument()
    expect(screen.getByRole("link", { name: "Torna ai conti" })).toBeInTheDocument()
  })
})

describe("Transactions", () => {
  async function seed() {
    const acc = await mockFinance.createAccount("u1", { name: "Everyday", type: "checking", currency: "USD", balance: 100 })
    await mockFinance.createTransaction("u1", { accountId: acc.id, type: "expense", amount: 20, currency: "USD", description: "Beans", date: new Date() })
    return acc
  }

  it.each([
    { lang: "it" as const, title: "Transazioni", sub: "1 transazione", tabs: ["Tutti", "Entrate", "Uscite", "Trasferimenti"], search: "Cerca transazioni", add: "Nuova transazione", today: "Oggi", empty: null },
    { lang: "en" as const, title: "Transactions", sub: "1 transaction", tabs: ["All", "Income", "Expenses", "Transfers"], search: "Search transactions", add: "New Transaction", today: "Today", empty: null },
  ])("$lang: the page, its tabs and its filters", async ({ lang, title, sub, tabs, search, add, today }) => {
    await seed()
    showIn(lang, <TransactionsShell />)
    expect(await screen.findByRole("heading", { name: title })).toBeInTheDocument()
    expect(await screen.findByText(sub)).toBeInTheDocument()
    for (const tab of tabs) expect(screen.getByRole("tab", { name: new RegExp(`^${tab}`) })).toBeInTheDocument()
    expect(screen.getAllByRole("searchbox", { name: search }).length).toBeGreaterThan(0)
    expect(screen.getAllByRole("button", { name: add }).length).toBeGreaterThan(0)
    expect(screen.getAllByText(today).length).toBeGreaterThan(0)
  })

  it.each([
    { lang: "it" as const, head: "Nuova transazione", labels: ["Tipo", "Importo", "Data", "Descrizione", "Note (facoltative)"], submit: "Aggiungi transazione" },
    { lang: "en" as const, head: "New Transaction", labels: ["Type", "Amount", "Date", "Description", "Notes (optional)"], submit: "Add Transaction" },
  ])("$lang: the new-transaction form", async ({ lang, head, labels, submit }) => {
    await seed()
    showIn(lang, <NewTransactionDialog open onOpenChange={() => {}} />)
    expect(await screen.findByRole("heading", { name: head })).toBeInTheDocument()
    for (const l of labels) expect(screen.getByText(l)).toBeInTheDocument()
    expect(screen.getByRole("button", { name: submit })).toBeInTheDocument()
  })

  it("Italian: the pending pill and the status choices use the banking words", async () => {
    const acc = await seed()
    await mockFinance.createTransaction("u1", { accountId: acc.id, type: "expense", amount: 5, currency: "USD", description: "Pending one", date: new Date(), status: "pending" } as never)
    showIn("it", <TransactionsShell />)
    expect((await screen.findAllByText("In attesa")).length).toBeGreaterThan(0)
    for (const old of ["In sospeso", "Registrata", "Pending"]) expect(screen.queryByText(old)).toBeNull()
    cleanup()
    showIn("it", <NewTransactionDialog open onOpenChange={() => {}} />)
    fireEvent.click(await screen.findByRole("combobox", { name: "Stato" }))
    for (const w of ["In attesa", "Contabilizzata", "Riconciliata"]) expect(await screen.findByRole("option", { name: w })).toBeInTheDocument()
    expect(screen.queryByRole("option", { name: "Registrata" })).toBeNull()
  })

  it.each([
    { name: "an empty new transaction", tx: undefined, errors: ["L'importo deve essere positivo", "La descrizione è obbligatoria"] },
    { name: "a transfer with no destination", tx: { type: "transfer", transferToAccountId: null }, errors: ["Scegli il conto di destinazione"] },
    { name: "a transfer to its own account", tx: { type: "transfer", transferToAccountId: "acc" }, errors: ["Il conto di origine e quello di destinazione devono essere diversi"] },
  ])("Italian: the transaction form words $name", async ({ tx, errors }) => {
    const acc = { ...(await seed()), id: "acc" }
    const base = { id: "t1", accountId: "acc", amount: 5, currency: "USD", description: "Move", date: new Date(), splits: [], status: "cleared" }
    showIn("it", <TransactionFormDialog open onOpenChange={() => {}} transaction={tx ? ({ ...base, ...tx } as never) : null} accounts={[acc]} categories={[]} onSubmit={() => {}} isPending={false} />)
    await screen.findByRole("dialog")
    fireEvent.submit(document.querySelector("form")!)
    for (const e of errors) expect(await screen.findByText(e)).toBeInTheDocument()
    for (const old of ["Select the destination account", "Description is required", "Amount must be positive", "Source and destination must differ"]) expect(screen.queryByText(old)).toBeNull()
  })

  it.each([
    { lang: "it" as const, split: "2 categorie", gone: "categories" },
    { lang: "en" as const, split: "2 categories", gone: "categorie" },
  ])("$lang: a split transaction counts its categories", async ({ lang, split, gone }) => {
    const acc = await seed()
    const [food, fun] = (await mockFinance.getCategories("u1")).slice(0, 2)
    await mockFinance.createTransaction("u1", {
      accountId: acc.id, type: "expense", amount: 30, currency: "USD", description: "Mixed basket", date: new Date(),
      splits: [{ id: "s1", categoryId: food.id, amount: 10 }, { id: "s2", categoryId: fun.id, amount: 20 }],
    } as never)
    showIn(lang, <TransactionsShell />)
    expect((await screen.findAllByText(split)).length).toBeGreaterThan(0)
    expect(screen.queryByText(new RegExp(`\\b${gone}\\b`))).toBeNull()
  })

  it.each([
    { lang: "it" as const, saved: "Verrà salvata come:", original: "Originale:" },
    { lang: "en" as const, saved: "Will be saved as:", original: "Original:" },
  ])("$lang: the edit form words the normalised and the original description", async ({ lang, saved, original }) => {
    const acc = await seed()
    const tx = { id: "t1", accountId: acc.id, type: "expense", amount: 9, currency: "USD", description: "AMZN MKTP US", rawDescription: "AMZN MKTP US*2K3", date: new Date(), splits: [], status: "cleared" }
    showIn(lang, <TransactionFormDialog open onOpenChange={() => {}} transaction={tx as never} accounts={[acc]} categories={[]} onSubmit={() => {}} isPending={false} />)
    expect(await screen.findByText(new RegExp(`^${saved}`))).toBeInTheDocument()
    expect(screen.getByText(new RegExp(`^${original}`))).toBeInTheDocument()
  })

  it.each([
    { lang: "it" as const, auto: "Automatico", flip: "Considera gli importi positivi come spese (inverti la convenzione dei segni)", preview: "Anteprima — prime 2 righe", invalid: "Non valida", gone: ["Auto", "Treat positive", "Preview", "Invalid", "2. Map"] },
    { lang: "en" as const, auto: "Auto", flip: "Treat positive amounts as expenses (flip sign convention)", preview: "Preview — first 2 rows", invalid: "Invalid", gone: ["Automatico", "Anteprima", "Non valida"] },
  ])("$lang: the CSV import's mapping step", async ({ lang, auto, flip, preview, invalid, gone }) => {
    const acc = await seed()
    showIn(lang, <ImportDialog open onOpenChange={() => {}} accounts={[acc]} />)
    // Radix Select needs these in jsdom.
    Element.prototype.hasPointerCapture = () => false
    Element.prototype.scrollIntoView = () => {}
    fireEvent.keyDown(screen.getByRole("combobox"), { key: "Enter" })
    fireEvent.click(await screen.findByRole("option", { name: "Everyday" }))
    const input = document.querySelector('input[type="file"]') as HTMLInputElement
    const csv = "Date,Description,Amount\n2024-01-15,Coffee,-3.5\n2024-01-16,Tea,oops\n"
    fireEvent.change(input, { target: { files: [new File([csv], "bank.csv", { type: "text/csv" })] } })
    await screen.findByText(lang === "it" ? "2 righe · 3 colonne" : "2 rows · 3 columns")
    fireEvent.click(await screen.findByRole("button", { name: lang === "it" ? "Avanti" : "Next" }))
    await screen.findByText(lang === "it" ? "Associa le colonne del CSV" : "Map CSV Columns")
    expect(screen.getByText(lang === "it" ? "2. Associa" : "2. Map")).toBeInTheDocument()
    expect(await screen.findByText(preview)).toBeInTheDocument()
    expect(screen.getByText(flip)).toBeInTheDocument()
    expect(screen.getAllByText(auto).length).toBeGreaterThan(0)
    expect(screen.getByText(invalid)).toBeInTheDocument()
    for (const g of gone) expect(screen.queryByText(new RegExp(`^${g}$`))).toBeNull()
  })

  it("Italian: a Money Manager file with the wrong headers is refused in Italian", async () => {
    showIn("it", <MMImportDialog open onOpenChange={() => {}} />)
    const input = document.querySelector('input[type="file"]') as HTMLInputElement
    fireEvent.change(input, { target: { files: [new File(["a,b,c\n1,2,3\n"], "mm.csv", { type: "text/csv" })] } })
    expect(await screen.findByText("Le intestazioni non corrispondono al formato di Money Manager")).toBeInTheDocument()
    expect(screen.queryByText(/Headers don't match/)).toBeNull()
  })

  it.each([
    { lang: "it" as const, title: "Esporta transazioni", pick: "Scegli un intervallo di date per vedere l'anteprima.", dl: "Scarica CSV" },
    { lang: "en" as const, title: "Export Transactions", pick: "Pick a date range to preview the export.", dl: "Download CSV" },
  ])("$lang: the export dialog", async ({ lang, title, pick, dl }) => {
    showIn(lang, <TransactionExportDialog open onOpenChange={() => {}} />)
    expect(await screen.findByRole("heading", { name: title })).toBeInTheDocument()
    expect(screen.getByText(pick)).toBeInTheDocument()
    expect(screen.getByRole("button", { name: dl })).toBeInTheDocument()
  })

  it.each([
    { lang: "it" as const, title: "Importa da Money Manager", step: "1. Carica", hint: "Esporta da Money Manager → Impostazioni → Esporta dati" },
    { lang: "en" as const, title: "Import from Money Manager", step: "1. Upload", hint: "Export from Money Manager → Settings → Export Data" },
  ])("$lang: the Money Manager import's first step", async ({ lang, title, step, hint }) => {
    showIn(lang, <MMImportDialog open onOpenChange={() => {}} />)
    expect(await screen.findByRole("heading", { name: title })).toBeInTheDocument()
    expect(screen.getByText(step)).toBeInTheDocument()
    expect(screen.getByText(hint)).toBeInTheDocument()
  })
})
