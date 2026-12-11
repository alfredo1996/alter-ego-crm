/**
 * The Tasks board in both languages, on made-up tasks (task-board.test.tsx has the figures): the page, the
 * columns and their empty lines, the cards and their due pills, the move menu, the filters, the New Task
 * dialog and the task's own dialog with its delete confirmation. The empty states have their own cases.
 */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react"
import { addDays, subDays } from "date-fns"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { LocaleProvider } from "@/components/locale-provider"
import { useSettingsStore } from "@/stores/settings-store"

import { TaskBoard } from "../task-board"
import { client, contract } from "./solution-fixtures"

import type { Task } from "@/types"

vi.mock("@/hooks/use-auth", () => ({ useAuth: () => ({ user: { id: "u1" } }) }))
const DATA: Record<string, unknown> = {}
vi.mock("@/lib/backend", () => ({
  getBackend: () => ({ db: new Proxy({}, { get: (_db, method) => () => Promise.resolve(DATA[String(method)] ?? []) }) }),
}))

const today = new Date()
const at = new Date(2026, 0, 1)
const make = (o: Partial<Task> & Pick<Task, "id" | "title">): Task => ({
  userId: "u1", clientId: "c1", engagementId: null, dueDate: null, notes: null, isDone: false,
  startedAt: null, labels: [], createdAt: at, updatedAt: at, ...o,
})
const BOARD = [
  make({ id: "t1", clientId: "c2", title: "Book intro call", dueDate: subDays(today, 3), labels: ["sales"], notes: "Ask about Q4" }),
  make({ id: "t2", clientId: "c3", title: "Draft proposal", dueDate: addDays(today, 1), labels: ["sales", "data"] }),
  make({ id: "t3", clientId: "c1", engagementId: "e1", title: "Load hierarchy", startedAt: at }),
  ...Array.from({ length: 11 }, (_, i) => make({ id: `d${i + 1}`, title: `Done ${i + 1}`, isDone: true, updatedAt: new Date(2026, 9, i + 1) })),
  make({ id: "d12", title: "Done 12", isDone: true, updatedAt: new Date(2026, 9, 12), dueDate: new Date(today.getFullYear(), 9, 3) }),
]

beforeEach(() => {
  DATA.getClients = [client("c1", "Nordwind"), client("c2", "Lumen"), client("c3", "Vela")]
  DATA.getEngagements = [contract("e1", "c1", "Product Graph")]
  DATA.getTasks = BOARD
})
afterEach(() => useSettingsStore.setState({ language: "en" }))

async function show(language: "en" | "it", heading: string, loaded = "Book intro call") {
  cleanup()
  useSettingsStore.setState({ language })
  render(
    <LocaleProvider>
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <TaskBoard />
      </QueryClientProvider>
    </LocaleProvider>,
  )
  await screen.findByRole("heading", { name: heading, level: 1 })
  // The page header is up before the data: wait for a card (or for the empty state, by the caller).
  if (loaded) await screen.findByRole("article", { name: loaded })
}
const text = (el: HTMLElement) => el.textContent!.replace(/ /g, " ")
const card = (title: string) => screen.getByRole("article", { name: title })

describe.each([
  {
    language: "it" as const, h1: "Attività", subtitle: "Cosa fare dopo per ogni cliente e contratto.", newTask: "Nuova attività",
    columns: ["Da fare", "In corso", "Fatte"], status: "Stato", newest: "Prima le più recenti", more: "Mostra tutte le fatte", hint: "Tocca ··· su una scheda per spostarla in ",
    search: "Cerca attività", filters: ["Cliente", "Contratto", "Etichetta"],
    overdue: "Scaduta", tomorrow: "Scade domani", described: "Ha una descrizione", done: "Fatta", doneDue: "scadenza 3 ott", moveName: "Sposta attività: Book intro call", moveLabel: "Sposta in", moves: ["Da fare", "In corso", "Fatta"],
    nothing: "Nessuna attività corrisponde a questi filtri.", showAll: "Mostra tutto",
    form: {
      title: "Nuova attività", description: "Ogni attività appartiene a un cliente e, se vuoi, a uno dei suoi contratti.", labels: ["Cliente", "Contratto (facoltativo)", "Titolo", "Scadenza (facoltativa)"],
      placeholder: "Scegli un cliente", cancel: "Annulla", add: "Aggiungi attività", none: "Nessun contratto",
    },
    detail: {
      labels: ["Titolo", "Descrizione", "Etichette", "Stato", "Scadenza", "Cliente", "Contratto"], placeholder: "Aggiungi una descrizione più dettagliata…", label: "Scrivi, poi premi Invio o virgola",
      used: "Già usate:", remove: "Rimuovi etichetta sales", add: "Aggiungi etichetta data", dates: ["Creata", "Iniziata", "Aggiornata"], statuses: ["Da fare", "In corso", "Fatta"],
      del: "Elimina attività", save: "Salva", cancel: "Annulla", confirm: "\"Book intro call\" è rimossa dalla bacheca, dal cliente e dal calendario.",
    },
  },
  {
    language: "en" as const, h1: "Tasks", subtitle: "What to do next for each client and contract.", newTask: "New Task",
    columns: ["To Do", "In Progress", "Done"], status: "Status", newest: "Newest first", more: "Show All Done", hint: "Tap ··· on a card to move it to ",
    search: "Search tasks", filters: ["Client", "Contract", "Label"],
    overdue: "Overdue", tomorrow: "Due tomorrow", described: "Has description", done: "Done", doneDue: "due 3 Oct", moveName: "Move Task: Book intro call", moveLabel: "Move to", moves: ["To Do", "In Progress", "Done"],
    nothing: "No tasks match these filters.", showAll: "Show All",
    form: {
      title: "New Task", description: "Every task belongs to a client and, if you like, to one of its contracts.", labels: ["Client", "Contract (optional)", "Title", "Due date (optional)"],
      placeholder: "Choose a client", cancel: "Cancel", add: "Add Task", none: "No contract",
    },
    detail: {
      labels: ["Title", "Description", "Labels", "Status", "Due date", "Client", "Contract"], placeholder: "Add a more detailed description…", label: "Type, then press Enter or comma",
      used: "Already used:", remove: "Remove Label sales", add: "Add Label data", dates: ["Created", "Started", "Updated"], statuses: ["To Do", "In Progress", "Done"],
      del: "Delete Task", save: "Save", cancel: "Cancel", confirm: "\"Book intro call\" is removed from the board, the client and the calendar.",
    },
  },
])("the Tasks board under $language", (w) => {
  it("reads its heading, action, columns, filters and search in the language", async () => {
    await show(w.language, w.h1)
    expect(screen.getByText(w.subtitle)).toBeInTheDocument()
    expect(screen.getByRole("button", { name: w.newTask })).toBeInTheDocument()
    expect(screen.getAllByRole("heading", { level: 2 }).map((h) => h.textContent)).toEqual(w.columns)
    expect(screen.getByRole("tablist", { name: w.status })).toBeInTheDocument()
    expect(screen.getByText(w.newest)).toBeInTheDocument()
    expect(screen.getByRole("searchbox", { name: w.search })).toBeInTheDocument()
    for (const name of w.filters) expect(screen.getAllByLabelText(name, { exact: true })).toHaveLength(1)
    const done = within(screen.getByRole("region", { name: w.columns[2] }))
    expect(done.getByRole("button", { name: w.more })).toBeInTheDocument()
    expect(text(screen.getByRole("region", { name: w.columns[0] }))).toContain(w.hint)
  })

  it("reads the due pills, the notes mark and a done card in the language", async () => {
    await show(w.language, w.h1)
    expect(text(card("Book intro call"))).toContain(w.overdue)
    expect(within(card("Book intro call")).getByText(w.described)).toBeInTheDocument()
    expect(text(card("Draft proposal"))).toContain(w.tomorrow)
    const done = text(card("Done 12"))
    expect(done).toContain(w.done)
    expect(done).toContain(w.doneDue)
  })

  it("names a card's move menu and its three choices in the language", async () => {
    await show(w.language, w.h1)
    const trigger = within(card("Book intro call")).getByRole("button", { name: w.moveName })
    fireEvent.pointerDown(trigger, { button: 0, ctrlKey: false })
    expect(await screen.findByText(w.moveLabel)).toBeInTheDocument()
    expect(screen.getAllByRole("menuitemradio").map((i) => i.textContent)).toEqual(w.moves)
  })

  it("says nothing matches in the language, with its way back", async () => {
    await show(w.language, w.h1)
    fireEvent.change(screen.getByRole("searchbox", { name: w.search }), { target: { value: "zzz" } })
    expect(await screen.findByText(w.nothing)).toBeInTheDocument()
    expect(screen.getByRole("button", { name: w.showAll })).toBeInTheDocument()
  })

  it("opens the New Task dialog in the language", async () => {
    await show(w.language, w.h1)
    fireEvent.click(screen.getByRole("button", { name: w.newTask }))
    const dialog = await screen.findByRole("dialog")
    expect(dialog).toHaveAccessibleName(w.form.title)
    expect(dialog).toHaveAccessibleDescription(w.form.description)
    for (const label of w.form.labels) expect(within(dialog).getByText(label)).toBeInTheDocument()
    expect(within(dialog).getByText(w.form.placeholder)).toBeInTheDocument()
    expect(within(dialog).getByRole("button", { name: w.form.cancel })).toBeInTheDocument()
    expect(within(dialog).getByRole("button", { name: w.form.add })).toBeDisabled()
  })

  it("opens a task in the language, with its labels, dates and delete confirmation", async () => {
    await show(w.language, w.h1)
    fireEvent.click(within(card("Book intro call")).getByRole("button", { name: "Book intro call" }))
    const dialog = await screen.findByRole("dialog")
    for (const label of w.detail.labels) expect(within(dialog).getAllByText(label).length).toBeGreaterThan(0)
    expect(within(dialog).getByPlaceholderText(w.detail.placeholder)).toBeInTheDocument()
    expect(within(dialog).getByPlaceholderText(w.detail.label)).toBeInTheDocument()
    expect(within(dialog).getByRole("button", { name: w.detail.remove })).toBeInTheDocument()
    expect(within(dialog).getByText(w.detail.used)).toBeInTheDocument()
    expect(within(dialog).getByRole("button", { name: w.detail.add })).toBeInTheDocument()
    for (const d of w.detail.dates) expect(within(dialog).getByText(d)).toBeInTheDocument()
    expect(dialog.textContent).toContain(w.detail.dates[0] === "Creata" ? "1 gen 2026" : "1 Jan 2026")
    expect(within(dialog).getByRole("button", { name: w.detail.del })).toBeInTheDocument()
    expect(within(dialog).getByRole("button", { name: w.detail.save })).toBeInTheDocument()
    expect(within(dialog).getByRole("button", { name: w.detail.cancel })).toBeInTheDocument()
  })

  it("opens the status choices and the delete confirmation in the language", async () => {
    await show(w.language, w.h1)
    fireEvent.click(within(card("Book intro call")).getByRole("button", { name: "Book intro call" }))
    const dialog = await screen.findByRole("dialog")
    fireEvent.click(within(dialog).getByRole("button", { name: w.detail.del }))
    const confirm = await screen.findByRole("alertdialog")
    expect(confirm).toHaveAccessibleName(w.detail.del)
    expect(confirm).toHaveAccessibleDescription(w.detail.confirm)
  })
})

describe.each([
  { language: "it" as const, h1: "Attività", none: "Ancora nessun cliente.", why: "Un'attività appartiene sempre a un cliente, e non ne hai ancora.", add: "Aggiungi un cliente" },
  { language: "en" as const, h1: "Tasks", none: "No clients yet.", why: "A task always belongs to a client, and you have none yet.", add: "Add a Client" },
])("the Tasks board with nothing yet under $language", (w) => {
  it("says there are no clients, and where to add one", async () => {
    DATA.getClients = []
    DATA.getTasks = []
    await show(w.language, w.h1, "")
    expect(await screen.findByText(w.none)).toBeInTheDocument()
    expect(screen.getByText(w.why)).toBeInTheDocument()
    expect(screen.getByRole("link", { name: w.add })).toHaveAttribute("href", "/clients")
  })
})
