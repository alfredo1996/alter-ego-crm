/**
 * Savings goals and Recurring in both languages: the heading and the main action, the empty state, the cards and
 * rows, the forms with their errors, the dialogs, the Suggested tab and a rule's history.
 */
import { act, cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { clearMockFinance, mockFinance } from "../adapter-mock"
import { plain, showIn } from "./helpers/language"
import { RecurringShell } from "../components/recurring/recurring-shell"
import { SavingsGoalsShell } from "../components/savings-goals/savings-goals-shell"
import { useCadence } from "../hooks/use-cadence"
import { useFinanceSettingsStore } from "../stores/finance-settings-store"

vi.mock("@alter-ego/ui/use-toast", () => ({ useToast: () => ({ toast: vi.fn() }) }))
vi.mock("../host", async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  useAuth: () => ({ user: { id: "u1", displayName: "Elena" } }),
  getBackend: () => ({ db: mockFinance }),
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
const days = (n: number) => new Date(Date.now() + n * 86_400_000)

describe("Savings goals", () => {
  it.each([
    { lang: "it" as const, title: "Obiettivi di risparmio", add: "Nuovo obiettivo", empty: "Ancora nessun obiettivo di risparmio", first: "Crea il tuo primo obiettivo", gone: ["No savings goals yet", "New Goal"] },
    { lang: "en" as const, title: "Savings Goals", add: "New Goal", empty: "No savings goals yet", first: "Create your first goal", gone: ["Ancora nessun obiettivo di risparmio"] },
  ])("$lang: the empty page", async ({ lang, title, add, empty, first, gone }) => {
    showIn(lang, <SavingsGoalsShell />)
    expect(await screen.findByRole("heading", { name: title })).toBeInTheDocument()
    expect(screen.getByRole("button", { name: add })).toBeInTheDocument()
    expect(screen.getByText(empty)).toBeInTheDocument()
    expect(screen.getByRole("button", { name: first })).toBeInTheDocument()
    for (const g of gone) expect(screen.queryByText(g)).toBeNull()
  })

  async function seed() {
    const holiday = await mockFinance.createSavingsGoal("u1", { name: "Holiday", targetAmount: 500, currency: "USD", targetDate: days(120), icon: "🎯", color: "#6366f1" })
    await mockFinance.updateSavingsGoal("u1", holiday.id, { currentAmount: 100 })
    const bike = await mockFinance.createSavingsGoal("u1", { name: "Bike", targetAmount: 300, currency: "USD", targetDate: days(-40), icon: "🚲", color: "#10b981" })
    await mockFinance.updateSavingsGoal("u1", bike.id, { currentAmount: 300, isCompleted: true })
    await mockFinance.createSavingsGoal("u1", { name: "Roof", targetAmount: 900, currency: "USD", targetDate: days(-5), icon: "🏠", color: "#ef4444" })
  }

  it.each([
    {
      lang: "it" as const, tabs: ["Tutti", "In corso", "Raggiunti"], tabsLabel: "Stato dell'obiettivo",
      words: ["Raggiunto", "Scaduto", "su ", "% risparmiato", "al mese per arrivarci", "giorni rimasti", "Obiettivo raggiunto!", "Data obiettivo", "5 giorni di ritardo"],
      sub: "risparmiati · prossima scadenza Holiday il ", add: "Aggiungi fondi a Holiday", actions: "Azioni per Holiday",
      gone: ["Reached", "Overdue", "saved", "a month gets you there", "days left", "Goal reached!", "Target date", "overdue", "next target"],
    },
    {
      lang: "en" as const, tabs: ["All", "In Progress", "Reached"], tabsLabel: "Goal status",
      words: ["Reached", "Overdue", "of ", "% saved", "a month gets you there", "days left", "Goal reached!", "Target date", "5 days overdue"],
      sub: "saved · next target Holiday on ", add: "Add Funds to Holiday", actions: "Actions for Holiday",
      gone: ["Raggiunto", "Scaduto", "risparmiati", "giorni rimasti"],
    },
  ])("$lang: the cards, the tabs and the subtitle", async ({ lang, tabs, tabsLabel, words, sub, add, actions, gone }) => {
    await seed()
    showIn(lang, <SavingsGoalsShell />)
    expect(await screen.findByRole("heading", { name: "Holiday" })).toBeInTheDocument()
    const list = screen.getByRole("tablist", { name: tabsLabel })
    for (const tab of tabs) expect(within(list).getByRole("tab", { name: new RegExp(`^${tab}`) })).toBeInTheDocument()
    for (const w of words) expect(leaf(w).length, w).toBeGreaterThan(0)
    expect(leaf(sub).length, sub).toBeGreaterThan(0)
    expect(screen.getByRole("button", { name: add })).toBeInTheDocument()
    expect(screen.getByRole("button", { name: actions })).toBeInTheDocument()
    expect(screen.getByRole("progressbar", { name: new RegExp(lang === "it" ? "^Holiday, 20% risparmiato$" : "^Holiday, 20% saved$") })).toBeInTheDocument()
    for (const g of gone) expect(leaf(g), g).toHaveLength(0)
  })

  it("Italian: add funds, the form with its errors, and the delete dialog", async () => {
    await seed()
    showIn("it", <SavingsGoalsShell />)
    fireEvent.click(await screen.findByRole("button", { name: "Aggiungi fondi a Holiday" }))
    const funds = await screen.findByRole("dialog", { name: "Aggiungi fondi" })
    expect(funds).toHaveTextContent("Aggiungi a “Holiday”. Attuale: ")
    expect(within(funds).getByText("Importo")).toBeInTheDocument()
    expect(within(funds).getByRole("button", { name: "Annulla" })).toBeInTheDocument()
    fireEvent.click(within(funds).getByRole("button", { name: "Annulla" }))
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull())

    fireEvent.click(screen.getByRole("button", { name: "Nuovo obiettivo" }))
    const form = await screen.findByRole("dialog", { name: "Nuovo obiettivo di risparmio" })
    expect(within(form).getByText("Fissa un traguardo di risparmio da raggiungere.")).toBeInTheDocument()
    for (const label of ["Nome dell'obiettivo", "Importo obiettivo", "Valuta", "Data obiettivo (facoltativa)", "Icona", "Colore"]) expect(within(form).getByText(label)).toBeInTheDocument()
    expect(within(form).getByPlaceholderText("es. Fondo d'emergenza")).toBeInTheDocument()
    expect(within(form).getAllByRole("button", { name: /^Scegli il colore #/ }).length).toBeGreaterThan(0)
    fireEvent.click(within(form).getByRole("button", { name: "Crea obiettivo" }))
    expect(await within(form).findByText("Il nome dell'obiettivo è obbligatorio")).toBeInTheDocument()
    expect(await within(form).findByText("L'importo obiettivo deve essere positivo")).toBeInTheDocument()
    fireEvent.click(within(form).getByRole("button", { name: "Annulla" }))
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull())

    fireEvent.pointerDown(screen.getByRole("button", { name: "Azioni per Holiday" }), { button: 0, ctrlKey: false })
    fireEvent.click(await screen.findByRole("menuitem", { name: "Elimina" }))
    const del = await screen.findByRole("alertdialog", { name: "Eliminare l'obiettivo?" })
    expect(del).toHaveTextContent("“Holiday” verrà eliminato definitivamente. L'operazione non si può annullare.")
  })
})

describe("cadence labels", () => {
  function Cadence({ frequency, interval }: { frequency: "daily" | "weekly" | "monthly" | "yearly"; interval: number }) {
    return <p>{useCadence().label({ frequency, interval })}</p>
  }
  it.each([
    ["en", "monthly", 1, "Monthly"],
    ["en", "yearly", 1, "Yearly"],
    ["en", "weekly", 2, "Every 2 weeks"],
    ["en", "daily", 3, "Every 3 days"],
    ["it", "monthly", 1, "Mensile"],
    ["it", "yearly", 1, "Annuale"],
    ["it", "weekly", 2, "Ogni 2 settimane"],
    ["it", "daily", 3, "Ogni 3 giorni"],
    ["it", "monthly", 6, "Ogni 6 mesi"],
  ] as const)("%s: %s x%i reads %s", (lang, frequency, interval, label) => {
    showIn(lang, <Cadence frequency={frequency} interval={interval} />)
    expect(screen.getByText(label)).toBeInTheDocument()
  })
})

describe("Recurring", () => {
  it.each([
    ["?tab=paused", "Paused"],
    ["?tab=nope", "Active"],
    ["", "Active"],
  ])("opens %s on the %s tab, and keeps the tab picked in the address", async (search, open) => {
    await mockFinance.createRecurringTransaction("u1", { description: "Gym", type: "expense", amount: 10, currency: "USD", categoryId: "c1", accountId: "a1", frequency: "monthly", interval: 1, startDate: new Date(), endDate: null, nextOccurrence: days(3) } as never)
    window.history.replaceState(null, "", `/recurring${search}`)
    showIn("en", <RecurringShell />)
    const tab = (name: string) => screen.getByRole("tab", { name: new RegExp(`^${name}`) })
    await screen.findByRole("tab", { name: /^Active/ })
    expect(tab(open)).toHaveAttribute("aria-selected", "true")
    fireEvent.mouseDown(tab("Paused"))
    expect(window.location.search).toBe("?tab=paused")
    fireEvent.mouseDown(tab("Active"))
    expect(window.location.search).toBe("")
  })

  it.each([
    { lang: "it" as const, title: "Transazioni ricorrenti", sub: "Nessuna regola attiva", add: "Nuova regola", empty: "Ancora nessuna regola ricorrente", first: "Crea la tua prima regola", tabs: ["Attive", "In pausa", "Suggerite"], gone: ["No recurring rules yet", "Nothing running", "New Rule"] },
    { lang: "en" as const, title: "Recurring Transactions", sub: "Nothing running", add: "New Rule", empty: "No recurring rules yet", first: "Create your first rule", tabs: ["Active", "Paused", "Suggested"], gone: ["Ancora nessuna regola ricorrente"] },
  ])("$lang: the empty page", async ({ lang, title, sub, add, empty, first, tabs, gone }) => {
    showIn(lang, <RecurringShell />)
    expect(await screen.findByRole("heading", { name: title })).toBeInTheDocument()
    expect(screen.getByText(sub)).toBeInTheDocument()
    expect(screen.getByRole("button", { name: add })).toBeInTheDocument()
    expect(screen.getByText(empty)).toBeInTheDocument()
    expect(screen.getByRole("button", { name: first })).toBeInTheDocument()
    for (const tab of tabs) expect(screen.getByRole("tab", { name: new RegExp(`^${tab}`) })).toBeInTheDocument()
    for (const g of gone) expect(screen.queryByText(g)).toBeNull()
  })

  async function seed() {
    const acc = await mockFinance.createAccount("u1", { name: "Everyday", type: "checking", currency: "USD", balance: 1000 })
    const due = days(3)
    const rule = { accountId: acc.id, type: "expense", amount: 30, currency: "USD", frequency: "monthly", interval: 1, startDate: due, nextDueDate: due, isActive: true, loanMeta: null }
    await mockFinance.createRecurringTransaction("u1", { ...rule, description: "Gym" } as never)
    await mockFinance.createRecurringTransaction("u1", { ...rule, description: "Salary", type: "income", amount: 2000 } as never)
    const paused = await mockFinance.createRecurringTransaction("u1", { ...rule, description: "Magazine", frequency: "weekly", interval: 2 } as never)
    await mockFinance.updateRecurringTransaction("u1", paused.id, { isActive: false })
    await mockFinance.createRecurringTransaction("u1", { ...rule, description: "Insurance", frequency: "yearly", amount: 480 } as never)
    return acc
  }

  it.each([
    {
      lang: "it" as const, strip: ["Entrate ogni mese", "Uscite ogni mese", "Resta ogni mese", "Prima delle spese di ogni giorno", "1 regola, più "], headers: ["Regola", "Ripete", "Prossima", "Importo"],
      row: ["Mensile", "prossima ", "Metti in pausa", "Cronologia", "Modifica", "Elimina"], gone: ["In every month", "Out every month", "Before day-to-day spending", "Monthly", "next ", "Pause", "History"],
      sub: /^3 attive · prossima: /, paused: ["In pausa", "Ogni 2 settimane", "Riprendi"],
    },
    {
      lang: "en" as const, strip: ["In every month", "Out every month", "Left every month", "Before day-to-day spending", "1 rule, plus "], headers: ["Rule", "Repeats", "Next", "Amount"],
      row: ["Monthly", "next ", "Pause", "History", "Edit", "Delete"], gone: ["Entrate ogni mese", "Mensile", "Cronologia"],
      sub: /^3 running · next: /, paused: ["Paused", "Every 2 weeks", "Resume"],
    },
  ])("$lang: the figures, the table, a row and the Paused tab", async ({ lang, strip, headers, row, gone, sub, paused }) => {
    await seed()
    showIn(lang, <RecurringShell />)
    expect(await screen.findByText("Gym")).toBeInTheDocument()
    expect(screen.getByText(sub)).toBeInTheDocument()
    for (const s of strip) expect(leaf(s).length, s).toBeGreaterThan(0)
    for (const h of headers) expect(screen.getAllByText(h).length, h).toBeGreaterThan(0)
    const gym = screen.getByText("Gym").closest("li")!
    for (const r of row.filter((x) => !x.endsWith(" "))) expect(within(gym).queryAllByText(r, { exact: false }).length + within(gym).queryAllByRole("button", { name: r }).length, r).toBeGreaterThan(0)
    expect(leaf(row.find((x) => x.endsWith(" "))!).length).toBeGreaterThan(0)
    for (const g of gone) expect(leaf(g), g).toHaveLength(0)
    expect(screen.queryByRole("button", { name: gone[gone.length - 1] })).toBeNull()
    fireEvent.mouseDown(screen.getByRole("tab", { name: new RegExp(`^${lang === "it" ? "In pausa" : "Paused"}`) }))
    fireEvent.click(screen.getByRole("tab", { name: new RegExp(`^${lang === "it" ? "In pausa" : "Paused"}`) }))
    expect(await screen.findByText("Magazine")).toBeInTheDocument()
    for (const p of paused) expect(leaf(p).length + screen.queryAllByRole("button", { name: p }).length, p).toBeGreaterThan(0)
  })

  it("Italian: a rule's history opens in Italian", async () => {
    await seed()
    showIn("it", <RecurringShell />)
    fireEvent.click(await within((await screen.findByText("Gym")).closest("li")!).findByRole("button", { name: "Cronologia" }))
    expect(await screen.findByRole("heading", { name: "Cronologia" })).toBeInTheDocument()
    expect(await screen.findByText("Ancora nessuna transazione generata da questa regola.")).toBeInTheDocument()
  })

  it("Italian: the form with its errors, then the delete dialog", async () => {
    await seed()
    showIn("it", <RecurringShell />)
    fireEvent.click(await screen.findByRole("button", { name: "Nuova regola" }))
    const form = await screen.findByRole("dialog", { name: "Nuova transazione ricorrente" })
    expect(within(form).getByText("Imposta una transazione che si ripete in automatico.")).toBeInTheDocument()
    for (const label of ["Descrizione", "Tipo", "Importo", "Conto", "Categoria", "Frequenza", "Ogni (intervallo)", "Data di inizio", "Data di fine"]) expect(within(form).getByText(label)).toBeInTheDocument()
    expect(within(form).getByPlaceholderText("es. Affitto mensile")).toBeInTheDocument()
    // The amount field has min=0.01: the browser itself would stop an empty one before the schema speaks.
    form.querySelector("form")!.noValidate = true
    fireEvent.click(within(form).getByRole("button", { name: "Crea regola" }))
    expect(await within(form).findByText("La descrizione è obbligatoria")).toBeInTheDocument()
    expect(within(form).queryByText("Description is required")).toBeNull()
    fireEvent.click(within(form).getByRole("button", { name: "Annulla" }))
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull())

    fireEvent.click(within((await screen.findByText("Gym")).closest("li")!).getByRole("button", { name: "Elimina" }))
    const del = await screen.findByRole("alertdialog", { name: "Elimina regola ricorrente" })
    expect(del).toHaveTextContent("Eliminare la regola “Gym”? Non verranno più generate transazioni, ma quelle già create restano.")
    expect(within(del).getByRole("button", { name: "Elimina regola" })).toBeInTheDocument()
  })

  describe("Suggested", () => {
    async function seedNetflix() {
      const acc = await mockFinance.createAccount("u1", { name: "Everyday", type: "checking", currency: "USD", balance: 1000 })
      const now = new Date()
      for (let i = 1; i <= 4; i++) {
        await mockFinance.createTransaction("u1", { accountId: acc.id, type: "expense", amount: 15, currency: "USD", description: "Netflix", date: new Date(now.getFullYear(), now.getMonth() - i, 6, 12) })
      }
    }

    it.each([
      { lang: "it" as const, tab: "Suggerite", words: ["Mensile", "Vista 4 volte, sempre il 6", "Conferma", "Ignora"], gone: ["Seen", "Confirm", "Dismiss", "always on"], intro: /Questi addebiti si ripetono/, label: "Date viste", confirm: "Conferma Netflix come ricorrente" },
      { lang: "en" as const, tab: "Suggested", words: ["Monthly", "Seen 4 times, always on the 6th", "Confirm", "Dismiss"], gone: ["Vista", "Conferma", "Ignora"], intro: /These charges repeat on your accounts/, label: "Dates seen", confirm: "Confirm Netflix as recurring" },
    ])("$lang: a repeating charge and its words", async ({ lang, tab, words, gone, intro, label, confirm }) => {
      await seedNetflix()
      showIn(lang, <RecurringShell />)
      await screen.findByRole("heading", { name: lang === "it" ? "Transazioni ricorrenti" : "Recurring Transactions" })
      fireEvent.mouseDown(screen.getByRole("tab", { name: new RegExp(`^${tab}`) }))
      fireEvent.click(screen.getByRole("tab", { name: new RegExp(`^${tab}`) }))
      expect(await screen.findByText(intro)).toBeInTheDocument()
      for (const w of words) expect(leaf(w).length + screen.queryAllByRole("button", { name: new RegExp(w) }).length, w).toBeGreaterThan(0)
      for (const g of gone) expect(leaf(g), g).toHaveLength(0)
      expect(screen.getByRole("list", { name: label })).toBeInTheDocument()
      expect(screen.getByText((_, el) => el?.tagName === "P" && plain(el.textContent).startsWith(lang === "it" ? "La conferma apre una nuova regola già compilata: mensile da Everyday, prossima il " : "Confirm opens a new rule already filled in: monthly from Everyday, next on "))).toBeInTheDocument()
      fireEvent.click(screen.getByRole("button", { name: confirm }))
      const dialog = await screen.findByRole("dialog", { name: lang === "it" ? "Segna come ricorrente" : "Mark as recurring" })
      for (const l of lang === "it" ? ["Conto", "Importo", "Frequenza", "Categoria", "Prossima scadenza"] : ["Account", "Amount", "Frequency", "Category", "Next due date"]) expect(within(dialog).getByText(l)).toBeInTheDocument()
      expect(within(dialog).getByRole("button", { name: lang === "it" ? "Crea" : "Create" })).toBeInTheDocument()
      expect(within(dialog).getByText(lang === "it" ? "mensile" : "monthly")).toBeInTheDocument()
    })

    // Back to ?tab=suggested moves only the address: the expenses are read all the same.
    it("reads the expenses when the address moves to the tab", async () => {
      await seedNetflix()
      window.history.replaceState(null, "", "/recurring")
      showIn("en", <RecurringShell />)
      await screen.findByRole("tab", { name: /^Suggested/ })
      act(() => window.history.replaceState(null, "", "/recurring?tab=suggested"))
      expect(await screen.findByRole("button", { name: "Confirm Netflix as recurring" })).toBeInTheDocument()
      expect(screen.queryByText("Nothing to suggest")).toBeNull()
      window.history.replaceState(null, "", "/")
    })

    it("Italian: with nothing to suggest it says so", async () => {
      showIn("it", <RecurringShell />)
      await screen.findByRole("heading", { name: "Transazioni ricorrenti" })
      fireEvent.mouseDown(screen.getByRole("tab", { name: /^Suggerite/ }))
      fireEvent.click(screen.getByRole("tab", { name: /^Suggerite/ }))
      expect(await screen.findByText("Niente da suggerire")).toBeInTheDocument()
      expect(screen.getByText("Nessuna spesa ricorrente trovata negli ultimi 13 mesi.")).toBeInTheDocument()
    })
  })
})
