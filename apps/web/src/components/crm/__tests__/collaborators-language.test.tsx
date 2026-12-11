/**
 * The Collaborators page in both languages, over a fixed clock (15 Oct 2026, Q4): Studio Verdi has a fee that
 * changes in March, Giulia Neri is on a contract and has no fee, Lab Nove is inactive with an ended fee. The
 * figures are collaborators-shell.test.tsx's; this checks the words: the page, the cards, the menu, the delete
 * dialog, the form with its fee changes and the On Contracts section with its form errors.
 */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react"
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest"

import { LocaleProvider } from "@/components/locale-provider"
import { useSettingsStore } from "@/stores/settings-store"

import { CollaboratorsShell } from "../collaborators-shell"

vi.mock("@/hooks/use-auth", () => ({ useAuth: () => ({ user: { id: "u1" } }) }))
vi.mock("@/modules", async (actual) => ({ ...(await actual<Record<string, unknown>>()), isModuleOn: () => true }))

const at = new Date(2026, 0, 1)
const collaborator = (id: string, name: string, extra: Record<string, unknown>) => ({
  id, userId: "u1", name, type: "freelancer", notes: null, isActive: true, fee: null, createdAt: at, updatedAt: at, ...extra,
})
const DATA: Record<string, unknown> = {
  getCollaborators: [
    collaborator("verdi", "Studio Verdi", { type: "company", fee: { amount: 2400, from: "2026-01", until: null, changes: [{ from: "2027-03", amount: 2600 }] } }),
    collaborator("giulia", "Giulia Neri", {}),
    collaborator("lab", "Lab Nove Srl", { type: "company", isActive: false, notes: "Design system", fee: { amount: 900, from: "2025-01", until: "2026-06", changes: [] } }),
  ],
  getClients: [{ id: "c1", userId: "u1", name: "Nordwind", vatNumber: null, email: null, contactName: null, contactPhone: null, notes: null, isActive: true, createdAt: at, updatedAt: at }],
  getEngagements: [{
    id: "e1", userId: "u1", clientId: "c1", name: "Product Graph", opportunityId: null, dailyRate: 520, vatApplicable: true, contractedDays: 80,
    defaultDaysPerMonth: 8, startMonth: "2026-09", endMonth: null, endDate: null, isActive: true, notes: null, createdAt: at, updatedAt: at,
  }],
  getAssignments: [{
    id: "a1", userId: "u1", collaboratorId: "giulia", engagementId: "e1", dailyRate: 320, from: "2026-09", until: "2027-02",
    defaultDays: 4, monthDays: { "2026-11": 6 }, createdAt: at, updatedAt: at,
  }],
}
vi.mock("@/lib/backend", () => ({
  getBackend: () => ({ db: new Proxy({}, { get: (_db, method) => () => Promise.resolve(DATA[String(method)] ?? []) }) }),
}))

beforeAll(() => vi.setSystemTime(new Date(2026, 9, 15)))
afterAll(() => vi.useRealTimers())
afterEach(() => useSettingsStore.setState({ language: "en" }))

function renderPage(language: "en" | "it") {
  cleanup()
  useSettingsStore.setState({ language })
  return render(
    <LocaleProvider>
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <CollaboratorsShell />
      </QueryClientProvider>
    </LocaleProvider>,
  )
}
const text = (el: HTMLElement) => el.textContent!.replace(/ /g, " ")
const openMenu = (name: string) => {
  const more = screen.getByRole("button", { name })
  fireEvent.pointerDown(more, { button: 0, ctrlKey: false })
  fireEvent.click(more)
}

describe.each([
  {
    language: "it" as const, h1: "Collaboratori", subtitle: "I freelance e le società che l'azienda paga, e quanto costano.", newButton: "Nuovo collaboratore",
    strip: ["2 attivi", "al mese di compensi fissi", "questo trimestre", "T4 2026"], tabs: ["Tutti 3", "Attivi 2", "Inattivi 1"],
    verdi: ["Società", "Attivo", "2.400 € al mese da gen 2026 · 2.600 € da mar 2027 · senza fine", "Questo trimestre", "Prossimo trimestre", "T1 2027, la variazione di marzo"],
    giulia: ["Freelance", "Nessun compenso fisso", "Su Nordwind", "da set 2026 a feb 2027", "giorni pianificati"], meter: /^Giorni usati su Nordwind/,
    lab: ["Inattivo", "T4 2026, compenso terminato", "Note", "Design system"],
    more: "Altre azioni per Studio Verdi", edit: "Modifica collaboratore", del: "Elimina collaboratore",
    delText: "\"Studio Verdi\" viene eliminato e il suo compenso fisso esce dal piano.",
    form: {
      title: "Nuovo collaboratore", description: "I compensi sono al netto dell'IVA. Niente qui è una busta paga o una cifra fiscale.", labels: ["Nome", "Tipo", "Note", "Compenso fisso", "Attivo"],
      options: ["Freelance", "Società"], hint: "Mostrato nell'elenco e nel piano", feeSwitch: "Un compenso ogni mese", create: "Crea collaboratore", cancel: "Annulla", error: "Il nome è obbligatorio",
      fee: ["Al mese", "Da", "Fino a", "Variazioni", "Una variazione vale dal suo mese in poi, fino alla variazione successiva o alla fine."], addChange: "Aggiungi variazione",
      change: ["Variazione da", "Nuovo importo al mese"], saveChange: "Salva variazione", cancelChange: "Annulla variazione", changeError: "Scegli un mese",
    },
    assignments: {
      title: "Sui contratti", assign: "Aggiungi assegnazione", open: "Assegna a un contratto", edit: /^Modifica l'assegnazione su Nordwind/, remove: /^Rimuovi l'assegnazione su Nordwind/,
      line: ["da set 2026 a feb 2027", "il cliente paga"], group: "Nuova assegnazione", labels: ["Contratto", "Al giorno", "Giorni al mese", "Assegnazione da", "Assegnazione fino a"],
      cancel: "Annulla assegnazione", error: "Scegli un contratto", preview: "Anteprima del costo variabile",
    },
  },
  {
    language: "en" as const, h1: "Collaborators", subtitle: "The freelancers and companies the company pays, and what they cost.", newButton: "New Collaborator",
    strip: ["2 active", "a month in fixed fees", "this quarter", "Q4 2026"], tabs: ["All 3", "Active 2", "Inactive 1"],
    verdi: ["Company", "Active", "€2,400 a month since Jan 2026 · €2,600 from Mar 2027 · no end", "This quarter", "Next quarter", "Q1 2027, the change in March"],
    giulia: ["Freelancer", "No fixed fee", "On Nordwind", "Sep 2026 to Feb 2027", "days planned"], meter: /^Days used on Nordwind/,
    lab: ["Inactive", "Q4 2026, fee ended", "Notes", "Design system"],
    more: "More actions for Studio Verdi", edit: "Edit Collaborator", del: "Delete Collaborator",
    delText: "\"Studio Verdi\" is deleted, and its fixed fee leaves the Plan.",
    form: {
      title: "New Collaborator", description: "Fees are net of VAT. Nothing here is a payslip or a tax figure.", labels: ["Name", "Type", "Notes", "Fixed fee", "Active"],
      options: ["Freelancer", "Company"], hint: "Shown in the list and the plan", feeSwitch: "A fee every month", create: "Create Collaborator", cancel: "Cancel", error: "Name is required",
      fee: ["A month", "From", "Until", "Changes", "A change applies from its month on, until the next change or the end."], addChange: "Add Change",
      change: ["Change From", "New Amount a Month"], saveChange: "Save Change", cancelChange: "Cancel Change", changeError: "Pick a month",
    },
    assignments: {
      title: "On Contracts", assign: "Add Assignment", open: "Assign to Contract", edit: /^Edit the assignment on Nordwind/, remove: /^Remove the assignment on Nordwind/,
      line: ["Sep 2026 to Feb 2027", "the client pays"], group: "New assignment", labels: ["Contract", "A Day", "Days a Month", "Assignment From", "Assignment Until"],
      cancel: "Cancel Assignment", error: "Pick a contract", preview: "Variable cost preview",
    },
  },
])("the Collaborators page under $language", (w) => {
  it("reads its heading, action, strip and tabs in the language", async () => {
    renderPage(w.language)
    expect(await screen.findByRole("heading", { name: w.h1, level: 1 })).toBeInTheDocument()
    await screen.findByRole("article", { name: "Studio Verdi" })
    expect(screen.getByText(w.subtitle)).toBeInTheDocument()
    expect(screen.getByRole("button", { name: w.newButton })).toBeInTheDocument()
    const body = text(document.body)
    for (const part of w.strip) expect(body).toContain(part)
    for (const name of w.tabs) expect(screen.getByRole("tab", { name })).toBeInTheDocument()
  })

  it("reads each card's type, fee, figures and notes in the language", async () => {
    renderPage(w.language)
    const verdi = text(await screen.findByRole("article", { name: "Studio Verdi" }))
    for (const part of w.verdi) expect(verdi).toContain(part)
    const giulia = screen.getByRole("article", { name: "Giulia Neri" })
    for (const part of w.giulia) expect(text(giulia)).toContain(part)
    expect(within(giulia).getByRole("progressbar", { name: w.meter })).toBeInTheDocument()
    const lab = text(screen.getByRole("article", { name: "Lab Nove Srl" }))
    for (const part of w.lab) expect(lab).toContain(part)
  })

  it("names the menu and its items, and words the delete dialog, in the language", async () => {
    renderPage(w.language)
    await screen.findByRole("article", { name: "Studio Verdi" })
    openMenu(w.more)
    expect(await screen.findByRole("menuitem", { name: w.edit })).toBeInTheDocument()
    fireEvent.click(screen.getByRole("menuitem", { name: w.del }))
    const dialog = await screen.findByRole("alertdialog")
    expect(dialog).toHaveAccessibleName(w.del)
    expect(dialog).toHaveAccessibleDescription(w.delText)
  })

  it("opens New Collaborator labelled in the language, with its fee changes and their errors", async () => {
    renderPage(w.language)
    await screen.findByRole("article", { name: "Studio Verdi" })
    fireEvent.click(screen.getByRole("button", { name: w.newButton }))
    const dialog = await screen.findByRole("dialog")
    expect(dialog).toHaveAccessibleName(w.form.title)
    expect(dialog).toHaveAccessibleDescription(w.form.description)
    for (const label of w.form.labels) expect(within(dialog).getByText(label)).toBeInTheDocument()
    for (const option of w.form.options) expect(within(dialog).getByRole("button", { name: option })).toBeInTheDocument()
    expect(within(dialog).getByText(w.form.hint)).toBeInTheDocument()
    fireEvent.click(within(dialog).getByRole("switch", { name: w.form.feeSwitch }))
    for (const label of w.form.fee) expect(within(dialog).getByText(label)).toBeInTheDocument()
    fireEvent.click(within(dialog).getByRole("button", { name: w.form.addChange }))
    for (const label of w.form.change) expect(within(dialog).getByText(label)).toBeInTheDocument()
    expect(within(dialog).getByRole("button", { name: w.form.cancelChange })).toBeInTheDocument()
    fireEvent.click(within(dialog).getByRole("button", { name: w.form.saveChange }))
    expect(await within(dialog).findByText(w.form.changeError)).toBeInTheDocument()
    fireEvent.click(within(dialog).getByRole("button", { name: w.form.create }))
    expect(await within(dialog).findByText(w.form.error)).toBeInTheDocument()
    expect(within(dialog).getByRole("button", { name: w.form.cancel })).toBeInTheDocument()
  })

  it("words the On Contracts section, its form and its error in the language", async () => {
    renderPage(w.language)
    const giulia = await screen.findByRole("article", { name: "Giulia Neri" })
    openMenu(within(giulia).getByRole("button", { name: /Giulia Neri$/ }).getAttribute("aria-label")!)
    fireEvent.click(await screen.findByRole("menuitem", { name: w.edit }))
    const dialog = await screen.findByRole("dialog")
    expect(within(dialog).getByText(w.assignments.title)).toBeInTheDocument()
    const section = text(dialog)
    for (const part of w.assignments.line) expect(section).toContain(part)
    expect(within(dialog).getByRole("button", { name: w.assignments.edit })).toBeInTheDocument()
    expect(within(dialog).getByRole("button", { name: w.assignments.remove })).toBeInTheDocument()
    expect(within(dialog).getByLabelText(w.assignments.preview)).toBeInTheDocument()
    fireEvent.click(within(dialog).getByRole("button", { name: w.assignments.open }))
    const group = within(dialog).getByRole("group", { name: w.assignments.group })
    for (const label of w.assignments.labels) expect(within(group).getByText(label)).toBeInTheDocument()
    expect(within(group).getByRole("button", { name: w.assignments.cancel })).toBeInTheDocument()
    fireEvent.click(within(group).getByRole("button", { name: w.assignments.assign }))
    expect(await within(group).findByRole("alert")).toHaveTextContent(w.assignments.error)
  })
})
