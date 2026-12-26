/**
 * Budgets and Categories in both languages: the heading and the main action, the empty state, the form with its
 * error, the delete dialog, and the built-in categories' names (a seed is translated, a name the user typed is not).
 */
import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { clearMockFinance, mockFinance } from "../adapter-mock"
import { plain, showIn } from "./helpers/language"
import { BudgetsShell } from "../components/budgets/budgets-shell"
import { CategoriesShell } from "../components/categories/categories-shell"
import { useFinanceSettingsStore } from "../stores/finance-settings-store"

vi.mock("@alter-ego/ui/use-toast", () => ({ useToast: () => ({ toast: vi.fn() }) }))
vi.mock("../host", async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  useAuth: () => ({ user: { id: "u1", displayName: "Elena" } }),
  getBackend: () => ({ db: mockFinance }),
}))
vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: vi.fn(), push: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
  usePathname: () => "/budgets",
}))

beforeEach(() => {
  localStorage.clear()
  clearMockFinance()
  // The fixtures are in USD, and the page totals only the default currency.
  useFinanceSettingsStore.setState({ defaultCurrency: "USD" })
})
afterEach(cleanup)

/** Elements whose own text holds it: a label next to a sibling element still counts. */
const leaf = (text: string) =>
  screen.queryAllByText((_, el) => plain(Array.from(el?.childNodes ?? []).filter((n) => n.nodeType === 3).map((n) => n.textContent).join("")).includes(text))

describe("Budgets", () => {
  it.each([
    { lang: "it" as const, title: "Budget", add: "Nuovo budget", empty: "Ancora nessun budget", first: "Crea il tuo primo budget", gone: ["No budgets yet", "New Budget", "Create your first budget"] },
    { lang: "en" as const, title: "Budgets", add: "New Budget", empty: "No budgets yet", first: "Create your first budget", gone: ["Ancora nessun budget"] },
  ])("$lang: the empty page", async ({ lang, title, add, empty, first, gone }) => {
    showIn(lang, <BudgetsShell />)
    expect(await screen.findByRole("heading", { name: title })).toBeInTheDocument()
    expect(screen.getByRole("button", { name: add })).toBeInTheDocument()
    expect(screen.getByText(empty)).toBeInTheDocument()
    expect(screen.getByRole("button", { name: first })).toBeInTheDocument()
    for (const g of gone) expect(screen.queryByText(g)).toBeNull()
  })

  it.each([
    {
      lang: "it" as const, summary: ["Spesi a", "su", "1 budget"], card: ["Mensile", "Tutte le spese", "In linea", "Ancora nulla speso", "rimasti"],
      legend: ["meno dell'80% del limite"], gone: ["Spent in", "On track", "Nothing spent yet", "left", "Monthly", "All expenses", "across"],
    },
    {
      lang: "en" as const, summary: ["Spent in", "of", "1 budget"], card: ["Monthly", "All expenses", "On track", "Nothing spent yet", "left"],
      legend: ["under 80% of the limit"], gone: ["Spesi", "In linea", "Mensile"],
    },
  ])("$lang: a budget's card, the month's summary and the legend", async ({ lang, summary, card, legend, gone }) => {
    await mockFinance.createBudget("u1", { name: "Groceries", amount: 100, currency: "USD", period: "monthly" })
    showIn(lang, <BudgetsShell />)
    expect(await screen.findByRole("heading", { name: "Groceries" })).toBeInTheDocument()
    for (const s of [...summary, ...card, ...legend]) expect(leaf(s).length, s).toBeGreaterThan(0)
    for (const g of gone) expect(leaf(g), g).toHaveLength(0)
    expect(screen.getByRole("list", { name: lang === "it" ? "Cosa significano le etichette" : "What the labels mean" })).toBeInTheDocument()
    expect(screen.getByRole("button", { name: lang === "it" ? "Azioni per Groceries" : "Actions for Groceries" })).toBeInTheDocument()
    expect(screen.getByRole("progressbar", { name: lang === "it" ? "Groceries, ancora nulla speso" : "Groceries, nothing spent yet" })).toBeInTheDocument()
  })

  it("Italian: an over-limit budget says by how much, and a spent-out one has no budget left", async () => {
    const acc = await mockFinance.createAccount("u1", { name: "Everyday", type: "checking", currency: "USD", balance: 100 })
    await mockFinance.createTransaction("u1", { accountId: acc.id, type: "expense", amount: 20, currency: "USD", description: "Beans", date: new Date() })
    await mockFinance.createBudget("u1", { name: "Zero", amount: 0, currency: "USD", period: "monthly" })
    showIn("it", <BudgetsShell />)
    expect((await screen.findAllByText(/^Oltre di /)).length).toBeGreaterThan(0)
    expect(leaf("Budget esaurito").length).toBeGreaterThan(0)
    expect(leaf("Over limit")).toHaveLength(0)
    expect(leaf("Over by")).toHaveLength(0)
  })

  it("Italian: the form with its errors, then the delete dialog", async () => {
    await mockFinance.createBudget("u1", { name: "Groceries", amount: 100, currency: "USD", period: "monthly" })
    showIn("it", <BudgetsShell />)
    fireEvent.click(await screen.findByRole("button", { name: "Nuovo budget" }))
    const form = await screen.findByRole("dialog", { name: "Nuovo budget" })
    expect(within(form).getByText("Imposta un limite di spesa per una categoria o per tutte le spese.")).toBeInTheDocument()
    for (const label of ["Nome", "Categoria", "Limite", "Periodo", "Riporto"]) expect(within(form).getByText(label)).toBeInTheDocument()
    expect(within(form).getByPlaceholderText("es. Spesa alimentare mensile")).toBeInTheDocument()
    fireEvent.click(within(form).getByRole("button", { name: "Crea budget" }))
    expect(await within(form).findByText("Il nome del budget è obbligatorio")).toBeInTheDocument()
    expect(await within(form).findByText("L'importo deve essere positivo")).toBeInTheDocument()
    expect(within(form).queryByText("Budget name is required")).toBeNull()
    fireEvent.click(within(form).getByRole("button", { name: "Annulla" }))
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull())

    fireEvent.pointerDown(screen.getByRole("button", { name: "Azioni per Groceries" }), { button: 0, ctrlKey: false })
    fireEvent.click(await screen.findByRole("menuitem", { name: "Elimina" }))
    const del = await screen.findByRole("alertdialog", { name: "Eliminare il budget?" })
    expect(del).toHaveTextContent("“Groceries” verrà eliminato definitivamente. L'operazione non si può annullare.")
    expect(within(del).getByRole("button", { name: "Annulla" })).toBeInTheDocument()
  })
})

describe("Categories", () => {
  it.each([
    { lang: "it" as const, title: "Categorie", add: "Nuova categoria", tabs: ["Tutte", "Entrate", "Spese"], search: "Cerca categorie", seed: "Stipendio", group: "Entrate", gone: ["Salary", "Not used this month"] },
    { lang: "en" as const, title: "Categories", add: "New Category", tabs: ["All", "Income", "Expenses"], search: "Search categories", seed: "Salary", group: "Income", gone: ["Stipendio"] },
  ])("$lang: the page, its tabs, the groups and the built-in names", async ({ lang, title, add, tabs, search, seed, group, gone }) => {
    showIn(lang, <CategoriesShell />)
    expect(await screen.findByRole("heading", { name: title })).toBeInTheDocument()
    expect(screen.getByRole("button", { name: add })).toBeInTheDocument()
    for (const tab of tabs) expect(screen.getByRole("tab", { name: new RegExp(`^${tab}`) })).toBeInTheDocument()
    expect(screen.getByRole("searchbox", { name: search })).toBeInTheDocument()
    expect(screen.getByRole("heading", { name: group })).toBeInTheDocument()
    expect(leaf(seed).length).toBeGreaterThan(0)
    for (const g of gone) expect(leaf(g), g).toHaveLength(0)
  })

  it("Italian: the search finds a built-in by its Italian name and says when nothing matches", async () => {
    showIn("it", <CategoriesShell />)
    const box = await screen.findByRole("searchbox", { name: "Cerca categorie" })
    fireEvent.change(box, { target: { value: "stipend" } })
    expect(leaf("Stipendio").length).toBeGreaterThan(0)
    expect(leaf("Mutuo")).toHaveLength(0)
    fireEvent.change(box, { target: { value: "zzz" } })
    expect(await screen.findByText("Nessuna categoria corrisponde a “zzz”.")).toBeInTheDocument()
  })

  it("Italian: a category the user typed stays as typed, with the form, its error and the delete dialog", async () => {
    await mockFinance.createCategory("u1", { name: "Pet Food", group: "food", icon: "HelpCircle", color: "#111111" })
    showIn("it", <CategoriesShell />)
    expect(await screen.findByText("Pet Food")).toBeInTheDocument()
    expect(screen.getAllByText("Tua").length).toBeGreaterThan(0)
    fireEvent.click(screen.getByRole("button", { name: "Nuova categoria" }))
    const form = await screen.findByRole("dialog", { name: "Nuova categoria" })
    expect(within(form).getByText("Crea una categoria personalizzata.")).toBeInTheDocument()
    for (const label of ["Nome", "Gruppo", "Colore"]) expect(within(form).getByText(label)).toBeInTheDocument()
    expect(within(form).getByPlaceholderText("es. Abbonamenti")).toBeInTheDocument()
    expect(within(form).getAllByRole("button", { name: /^Scegli il colore #/ }).length).toBeGreaterThan(0)
    fireEvent.click(within(form).getByRole("button", { name: "Crea categoria" }))
    expect(await within(form).findByText("Il nome della categoria è obbligatorio")).toBeInTheDocument()
    fireEvent.click(within(form).getByRole("button", { name: "Annulla" }))
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull())

    fireEvent.pointerDown(screen.getByRole("button", { name: "Azioni per Pet Food" }), { button: 0, ctrlKey: false })
    fireEvent.click(await screen.findByRole("menuitem", { name: "Elimina" }))
    const del = await screen.findByRole("alertdialog", { name: "Elimina categoria" })
    expect(del).toHaveTextContent("Eliminare la categoria “Pet Food”? Le transazioni che la usano resteranno senza categoria.")
  })

  it("a renamed built-in is data: it is not translated", async () => {
    const salary = (await mockFinance.getCategories("u1")).find((c) => c.name === "Salary")!
    await mockFinance.updateCategory("u1", salary.id, { name: "Paga" })
    showIn("it", <CategoriesShell />)
    expect(await screen.findByText("Paga")).toBeInTheDocument()
    expect(leaf("Stipendio")).toHaveLength(0)
  })

  it.each(["SALARY", "salary ", "Salary "])("a built-in renamed %j is data: shown as typed", async (name) => {
    const salary = (await mockFinance.getCategories("u1")).find((c) => c.name === "Salary")!
    await mockFinance.updateCategory("u1", salary.id, { name })
    showIn("it", <CategoriesShell />)
    expect(await screen.findByRole("heading", { name: "Categorie" })).toBeInTheDocument()
    expect(leaf(name)).toHaveLength(1)
    expect(leaf("Stipendio")).toHaveLength(0)
  })

  it.each(["Groceries ", "   "])("a category of the user's named %j does not take the page down", async (name) => {
    await mockFinance.createCategory("u1", { name, group: "food", icon: "HelpCircle", color: "#111111" })
    showIn("it", <CategoriesShell />)
    expect(await screen.findByRole("heading", { name: "Categorie" })).toBeInTheDocument()
    expect(leaf("Stipendio").length).toBeGreaterThan(0)
  })
})
