/**
 * The Solutions list, a solution's page and its Step dialog in both languages, over a fixed clock (15 Oct 2026)
 * and solution-fixtures.ts: Guest 360 is a building product on a five-step road with a Now step on a capped
 * contract, the knowledge graph is delivered with a data model. The figures are the solution tests'; this
 * checks the words: headings, pills, the road, the Now card, the pipeline, the journal, the sections, the data
 * model tables and their errors, the Step dialog and the delete dialog.
 */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react"
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest"

import { LocaleProvider } from "@/components/locale-provider"
import { useSettingsStore } from "@/stores/settings-store"

import { SolutionCatalog } from "../solution-catalog"
import { SolutionPage } from "../solution-page"
import { CHURN, DATA, GRAPH, ROAD, SEARCH } from "./solution-fixtures"

import type { MouseEvent, ReactNode } from "react"

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  usePathname: () => "/solutions",
  useSearchParams: () => new URLSearchParams(""),
}))
vi.mock("next/link", () => ({
  default: ({ href, onNavigate: _n, children, ...rest }: { href: string; onNavigate?: unknown; children: ReactNode }) => (
    <a href={href} {...rest} onClick={(e: MouseEvent) => e.preventDefault()}>
      {children}
    </a>
  ),
}))
vi.mock("@/hooks/use-auth", () => ({ useAuth: () => ({ user: { id: "u1" } }) }))
vi.mock("@/lib/backend", () => ({
  getBackend: () => ({ db: new Proxy({}, { get: (_db, method) => () => Promise.resolve(DATA[String(method)] ?? []) }) }),
}))

beforeAll(() => vi.useFakeTimers({ toFake: ["Date"], now: new Date(2026, 9, 15) }))
afterAll(() => vi.useRealTimers())
beforeEach(() => {
  DATA.getSolutions = [GRAPH, CHURN, SEARCH, ROAD]
  vi.stubGlobal(
    "ResizeObserver",
    class {
      constructor(private cb: ResizeObserverCallback) {}
      observe() {
        this.cb([{ contentRect: { width: 600 } } as ResizeObserverEntry], this as unknown as ResizeObserver)
      }
      unobserve() {}
      disconnect() {}
    },
  )
})
afterEach(() => {
  useSettingsStore.setState({ language: "en" })
  vi.unstubAllGlobals()
})

function renderIn(language: "en" | "it", page: ReactNode) {
  cleanup()
  useSettingsStore.setState({ language })
  return render(
    <LocaleProvider>
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{page}</QueryClientProvider>
    </LocaleProvider>,
  )
}
const text = (el: HTMLElement) => el.textContent!.replace(/ /g, " ")
const open = async (el: HTMLElement) => {
  fireEvent.pointerDown(el, { button: 0, ctrlKey: false })
  fireEvent.click(el)
}

describe.each([
  {
    language: "it" as const, h1: "Soluzioni", subtitle: "Dove sta andando ogni cliente e a che punto è il percorso.", newButton: "Nuova soluzione",
    tabs: ["Tutte 4", "Proposta 1", "In sviluppo 1", "Consegnata 1", "Dismessa 1"], search: "Cerca soluzioni", filters: ["Cliente", "Tipo", "Stack"],
    row: ["Prodotto", "Adesso:", "(passo 2 di 5)", "Dopo:", "Front-desk guest card, in Proposta", "6,5 di 11 giorni · 2 passi in pipeline", "Ancora nessun passo", "Ultima attività", "Ancora nessuna attività"],
    form: {
      title: "Nuova soluzione", description: "Cosa hai costruito, o stai proponendo, a un cliente. Le sezioni le scrivi dopo averla creata.",
      labels: ["Nome", "Cliente", "Contratto", "Stato", "Tipo", "Obiettivo (facoltativo)", "Dominio", "Stack"], preSales: "Nessuno (pre-vendita)", create: "Crea soluzione", cancel: "Annulla", error: "Il nome è obbligatorio",
    },
  },
  {
    language: "en" as const, h1: "Solutions", subtitle: "Where each client is going, and how far along the road is.", newButton: "New Solution",
    tabs: ["All 4", "Proposed 1", "Building 1", "Delivered 1", "Retired 1"], search: "Search solutions", filters: ["Client", "Kind", "Stack"],
    row: ["Product", "Now:", "(step 2 of 5)", "Next:", "Front-desk guest card, in Proposal", "6.5 of 11 days · 2 steps in the pipeline", "No steps yet", "Last activity", "No activity yet"],
    form: {
      title: "New Solution", description: "What you built, or are proposing, for a client. You write the sections once it is created.",
      labels: ["Name", "Client", "Contract", "Status", "Kind", "Target (optional)", "Domain", "Stack"], preSales: "None (pre-sales)", create: "Create Solution", cancel: "Cancel", error: "Name is required",
    },
  },
])("the Solutions list under $language", (w) => {
  it("reads its heading, action, tabs, search and filters in the language", async () => {
    renderIn(w.language, <SolutionCatalog />)
    expect(await screen.findByRole("heading", { name: w.h1, level: 1 })).toBeInTheDocument()
    await screen.findByRole("link", { name: "Guest 360" })
    expect(screen.getByText(w.subtitle)).toBeInTheDocument()
    expect(screen.getByRole("button", { name: w.newButton })).toBeInTheDocument()
    for (const name of w.tabs) expect(screen.getByRole("tab", { name })).toBeInTheDocument()
    expect(screen.getByRole("searchbox", { name: w.search })).toBeInTheDocument()
    for (const name of w.filters) expect(screen.getAllByLabelText(name, { exact: true }).length).toBeGreaterThan(0)
  })

  it("reads a row's kind, road, days and activity in the language", async () => {
    renderIn(w.language, <SolutionCatalog />)
    await screen.findByRole("link", { name: "Guest 360" })
    const body = text(document.body)
    for (const part of w.row) expect(body).toContain(part)
  })

  it("opens New Solution in the language, with its form error", async () => {
    renderIn(w.language, <SolutionCatalog />)
    await screen.findByRole("link", { name: "Guest 360" })
    fireEvent.click(screen.getByRole("button", { name: w.newButton }))
    const dialog = await screen.findByRole("dialog")
    expect(dialog).toHaveAccessibleName(w.form.title)
    expect(dialog).toHaveAccessibleDescription(w.form.description)
    for (const label of w.form.labels) expect(within(dialog).getByText(label)).toBeInTheDocument()
    expect(text(dialog)).toContain(w.form.preSales)
    expect(within(dialog).getByRole("button", { name: w.form.cancel })).toBeInTheDocument()
    fireEvent.click(within(dialog).getByRole("button", { name: w.form.create }))
    expect(await within(dialog).findByText(w.form.error)).toBeInTheDocument()
  })
})

describe.each([
  {
    language: "it" as const, back: "Torna a Soluzioni", pills: ["In sviluppo", "Prodotto"], meta: ["a rischio il 20 ott 2026", "Ultimo incontro 25 ott · "],
    actions: ["Registra lavoro", "Modifica dettagli", "Presenta", "Altre azioni"], target: "Obiettivo",
    road: ["Percorso", "Passo 2 di 5", "Fatto", "Adesso", "Dopo", "Più avanti", "Contratto · chiuso", "Trattativa · Proposta", "15 questions answered"], addStep: "Aggiungi passo",
    now: ["Adesso · Passo 2", "6,5 di 11 giorni usati", "Contratto · Guest MVP · attivo · ultima chiamata 25 ott 2026", "Attività aperte", "Back up and restore12 nov", "Apri in Attività"],
    pipeline: ["Prossimi passi in pipeline", "Ogni passo indica la trattativa che c'è dietro. Una volta vinta, il passo segue il suo contratto: giorni, fatture e andamento.", "Apri in Pipeline"],
    journal: ["Diario", "Sessioni di lavoro, chiamate, decisioni, eventi e passi, dai più recenti.", "Passo 1 fatto: Proof of concept"], filters: ["Tutto", "Lavoro", "Chiamate", "Decisioni", "Eventi", "Passi"],
    know: ["Cosa sappiamo", "0 di 7 sezioni scritte", "Ancora da scrivere:", "Perché il cliente la voleva, e cosa doveva cambiare per lui?", "Scrivi Scopo e obiettivo", "La sezione che la pre-vendita legge per prima. Non ancora scritta."],
    model: { title: "Modello dati", view: "Vista del modello dati", tabs: ["Grafo", "Entità", "Relazioni"], empty: "Ancora nessuna entità: aggiungile in Entità, poi come sono collegate.", choices: "Scelte di modellazione" },
    step: {
      addTitle: "Aggiungi passo", addDescription: "Passo 6 su Guest 360, in fondo al percorso.", editTitle: "Modifica passo", editDescription: "Passo 2 di 5 su Guest 360. Trascina i passi sul percorso per riordinarli.",
      labels: ["Titolo", "Stato", "Da", "A (facoltativo)", "Pagato da (facoltativo)", "Meta", "Esito"], states: ["Fatto", "Adesso", "Dopo", "Più avanti"], save: "Salva passo",
      moves: ["Anticipa", "Posticipa"], del: "Elimina passo", titleError: "Dai un nome al passo", outcomeError: "Di' com'è andata per segnare il passo Fatto", nowError: "Il passo 2 è Adesso: segnalo Fatto o impostalo a Dopo prima",
      delText: "\"MVP on the client's server\" (ott 2026) viene tolto dal percorso. Non si può annullare.",
    },
    del: { menu: "Elimina soluzione", text: "\"Guest 360\" viene eliminata, con le sue nove sezioni e il suo modello dati. Non si può annullare." },
  },
  {
    language: "en" as const, back: "Back to Solutions", pills: ["Building", "Product"], meta: ["at risk on 20 Oct 2026", "Last meeting 25 Oct · "],
    actions: ["Log Work", "Edit Details", "Present", "More actions"], target: "Target",
    road: ["Roadmap", "Step 2 of 5", "Done", "Now", "Next", "Later", "Contract · closed", "Opportunity · Proposal", "15 questions answered"], addStep: "Add Step",
    now: ["Now · Step 2", "6.5 of 11 days used", "Contract · Guest MVP · active · last call 25 Oct 2026", "Open tasks", "Back up and restore12 Nov", "Open in Tasks"],
    pipeline: ["Next Steps in the Pipeline", "Each step names the opportunity behind it. Once won, the step follows its contract: days, invoices and health.", "Open in Pipeline"],
    journal: ["Journal", "Work sessions, calls, decisions, events and steps, newest first.", "Step 1 done: Proof of concept"], filters: ["All", "Work", "Calls", "Decisions", "Events", "Steps"],
    know: ["What We Know", "0 of 7 sections written", "Still to write:", "Why did the client want it, and what had to change for them?", "Write Purpose and Target", "The section pre-sales reads first. Not written yet."],
    model: { title: "Data Model", view: "Data model view", tabs: ["Graph", "Entities", "Relations"], empty: "No entities yet: add them under Entities, then how they relate.", choices: "Modelling choices" },
    step: {
      addTitle: "Add Step", addDescription: "Step 6 on Guest 360, at the end of the road.", editTitle: "Edit Step", editDescription: "Step 2 of 5 on Guest 360. Drag steps on the roadmap to reorder them.",
      labels: ["Title", "State", "From", "To (optional)", "Paid by (optional)", "Goal", "Outcome"], states: ["Done", "Now", "Next", "Later"], save: "Save Step",
      moves: ["Move Earlier", "Move Later"], del: "Delete Step", titleError: "Name the step", outcomeError: "Say what came of it to mark the step Done", nowError: "Step 2 is Now: mark it Done or set it to Next first",
      delText: "\"MVP on the client's server\" (Oct 2026) is removed from the road. This can't be undone.",
    },
    del: { menu: "Delete Solution", text: "\"Guest 360\" is deleted, with its nine sections and its data model. This can't be undone." },
  },
])("a solution's page under $language", (w) => {
  it("reads its way back, pills, meta line and actions in the language", async () => {
    renderIn(w.language, <SolutionPage id="s4" />)
    const h1 = await screen.findByRole("heading", { level: 1 })
    expect(h1).toHaveTextContent("Guest 360")
    expect(screen.getByRole("link", { name: w.back })).toHaveAttribute("href", "/solutions")
    const header = text(h1.closest("header") ?? document.body)
    for (const part of [...w.pills, ...w.meta]) expect(header).toContain(part)
    for (const name of w.actions) expect(screen.getByRole("button", { name })).toBeInTheDocument()
    expect(screen.getByRole("heading", { name: w.target })).toBeInTheDocument()
  })

  it("reads the road, the Now card, the pipeline and the journal in the language", async () => {
    renderIn(w.language, <SolutionPage id="s4" />)
    await screen.findByRole("heading", { level: 1 })
    const body = text(document.body)
    for (const part of [...w.road, ...w.now, ...w.pipeline, ...w.journal]) expect(body).toContain(part)
    expect(screen.getByRole("button", { name: w.addStep })).toBeInTheDocument()
    const group = screen.getByRole("group", { name: w.language === "it" ? "Mostra" : "Show" })
    for (const name of w.filters) expect(within(group).getByRole("button", { name })).toBeInTheDocument()
  })

  it("reads the sections, their prompts and the empty data model in the language", async () => {
    renderIn(w.language, <SolutionPage id="s4" />)
    await screen.findByRole("heading", { level: 1 })
    const body = text(document.body)
    for (const part of w.know) expect(body).toContain(part)
    const model = screen.getByRole("region", { name: w.model.title })
    expect(within(model).getByRole("tablist", { name: w.model.view })).toBeInTheDocument()
    for (const name of w.model.tabs) expect(within(model).getByRole("tab", { name })).toBeInTheDocument()
    expect(within(model).getByText(w.model.empty)).toBeInTheDocument()
    expect(within(model).getByText(w.model.choices)).toBeInTheDocument()
  })

  it("opens Add Step and Edit Step in the language, with their errors", async () => {
    renderIn(w.language, <SolutionPage id="s4" />)
    await screen.findByRole("heading", { level: 1 })
    fireEvent.click(screen.getByRole("button", { name: w.addStep }))
    const add = await screen.findByRole("dialog")
    expect(add).toHaveAccessibleName(w.step.addTitle)
    expect(add).toHaveAccessibleDescription(w.step.addDescription)
    for (const label of w.step.labels) expect(within(add).getByText(label)).toBeInTheDocument()
    for (const state of w.step.states) expect(within(add).getByRole("radio", { name: state })).toBeInTheDocument()
    fireEvent.click(within(add).getByRole("button", { name: w.step.save }))
    expect(await within(add).findByRole("alert")).toHaveTextContent(w.step.titleError)
    fireEvent.change(within(add).getByRole("textbox", { name: w.step.labels[0] }), { target: { value: "Another" } })
    fireEvent.click(within(add).getByRole("radio", { name: w.step.states[1] }))
    fireEvent.click(within(add).getByRole("button", { name: w.step.save }))
    expect(await within(add).findByRole("alert")).toHaveTextContent(w.step.nowError)
  })

  it("words an existing step's dialog, its outcome error and its delete confirmation in the language", async () => {
    renderIn(w.language, <SolutionPage id="s4" />)
    await screen.findByRole("heading", { level: 1 })
    fireEvent.click(screen.getByRole("button", { name: new RegExp("MVP on the client's server") }))
    const dialog = await screen.findByRole("dialog")
    expect(dialog).toHaveAccessibleName(w.step.editTitle)
    expect(dialog).toHaveAccessibleDescription(w.step.editDescription)
    for (const name of w.step.moves) expect(within(dialog).getByRole("button", { name })).toBeInTheDocument()
    fireEvent.click(within(dialog).getByRole("radio", { name: w.step.states[0] }))
    fireEvent.click(within(dialog).getByRole("button", { name: w.step.save }))
    expect(await within(dialog).findByRole("alert")).toHaveTextContent(w.step.outcomeError)
    fireEvent.click(within(dialog).getByRole("button", { name: w.step.del }))
    const confirm = await screen.findByRole("alertdialog")
    expect(confirm).toHaveAccessibleName(w.step.del)
    expect(confirm).toHaveAccessibleDescription(w.step.delText)
  })

  it("words the delete confirmation in the language", async () => {
    renderIn(w.language, <SolutionPage id="s4" />)
    await screen.findByRole("heading", { level: 1 })
    await open(screen.getByRole("button", { name: w.actions[3] }))
    fireEvent.click(await screen.findByRole("menuitem", { name: w.del.menu }))
    const confirm = await screen.findByRole("alertdialog")
    expect(confirm).toHaveAccessibleName(w.del.menu)
    expect(confirm).toHaveAccessibleDescription(w.del.text)
  })
})

describe.each([
  {
    language: "it" as const, graph: "Grafo del modello dati: 2 entità, 1 relazione", tabs: ["Grafo", "Entità", "Relazioni"], add: "Aggiungi entità", headers: ["Nome", "Fonte", "Note"], entityName: "Nome dell'entità 1",
    addRelation: "Aggiungi relazione", relationEnd: "Relazione 2: Da", relationType: "Tipo della relazione 2", remove: "Rimuovi relazione 2", save: "Salva modello dati", error: "Relazione 2: scegli un'entità a ogni estremo",
    sections: ["Scopo e obiettivo", "Requisiti", "KPI", "Fonti dati", "Modello dati", "Architettura", "Risultati"], unsaved: "Modifica Requisiti",
  },
  {
    language: "en" as const, graph: "Data model graph: 2 entities, 1 relation", tabs: ["Graph", "Entities", "Relations"], add: "Add Entity", headers: ["Name", "Source", "Notes"], entityName: "Entity 1 name",
    addRelation: "Add Relation", relationEnd: "Relation 2 From", relationType: "Relation 2 type", remove: "Remove relation 2", save: "Save Data Model", error: "Relation 2: pick an entity at each end",
    sections: ["Purpose and Target", "Requirements", "KPIs", "Data Sources", "Data Model", "Architecture", "Results"], unsaved: "Edit Requirements",
  },
])("the knowledge graph's page under $language", (w) => {
  it("reads the graph, the sections and the data model tables in the language, and refuses a relation with an open end", async () => {
    renderIn(w.language, <SolutionPage id="s1" />)
    await screen.findByRole("heading", { level: 1 })
    expect(screen.getByRole("img", { name: w.graph })).toBeInTheDocument()
    const nav = screen.getByRole("navigation", { name: w.language === "it" ? "Sezioni" : "Sections" })
    for (const name of w.sections) expect(within(nav).getByText(name)).toBeInTheDocument()
    expect(screen.getByRole("button", { name: w.unsaved })).toBeInTheDocument()
    fireEvent.mouseDown(screen.getByRole("tab", { name: w.tabs[1] }), { button: 0 })
    expect(screen.getByRole("button", { name: w.add })).toBeInTheDocument()
    for (const header of w.headers) expect(screen.getAllByText(header).length).toBeGreaterThan(0)
    expect(screen.getByRole("textbox", { name: w.entityName })).toBeInTheDocument()
    fireEvent.mouseDown(screen.getByRole("tab", { name: w.tabs[2] }), { button: 0 })
    fireEvent.click(screen.getByRole("button", { name: w.addRelation }))
    expect(screen.getByRole("combobox", { name: w.relationEnd })).toBeInTheDocument()
    expect(screen.getByRole("textbox", { name: w.relationType })).toBeInTheDocument()
    expect(screen.getByRole("button", { name: w.remove })).toBeInTheDocument()
    fireEvent.click(screen.getByRole("button", { name: w.save }))
    expect(await screen.findByText(w.error)).toBeInTheDocument()
  })
})

describe("what is late, in Italian", () => {
  it("says In ritardo, Scaduta, what was left open and whose days the card shows", async () => {
    const journal = DATA.getJournal
    vi.setSystemTime(new Date(2026, 11, 1))
    DATA.getSolutions = [{ ...ROAD, steps: ROAD.steps.map((x, i) => (i === 1 ? { ...x, paidBy: null } : x)) }]
    DATA.getJournal = [
      { id: "a", userId: "u1", clientId: "c1", solutionId: "s4", engagementId: null, kind: "work", date: "2026-11-28", time: null, follows: null, replaces: null, stepTitle: null, text: "Caricato", decisions: [], links: [], next: "Chiedere l'elenco dei negozi", source: null, createdAt: new Date(), updatedAt: new Date() },
    ]
    try {
      renderIn("it", <SolutionPage id="s4" />)
      const card = (await screen.findByRole("heading", { level: 2, name: "MVP on the client's server" })).closest("section")!
      expect(text(card)).toContain("In ritardo")
      expect(text(card)).toContain("Rimasto in sospeso nel diarioChiedere l'elenco dei negozi28 nov · in attesa da 3 giorni")
      expect(text(card)).toContain("Contratto della soluzione · Guest MVP · attivo")
      expect(within(card).getAllByText("Scaduta")).toHaveLength(2)
    } finally {
      DATA.getJournal = journal
      vi.setSystemTime(new Date(2026, 9, 15))
    }
  })
})
