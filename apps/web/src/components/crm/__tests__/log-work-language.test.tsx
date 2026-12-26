/**
 * The Log Work dialog (a Solution's journal) in both languages: its labels, its hints, the Now step, a form error and
 * the dialog of an entry being edited. The words the owner types stay as typed.
 */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { fireEvent, render, screen, within } from "@testing-library/react"
import { afterEach, describe, expect, it, vi } from "vitest"

import { LocaleProvider } from "@/components/locale-provider"
import { useSettingsStore } from "@/stores/settings-store"

import { LogWorkDialog } from "../log-work-dialog"

vi.mock("@/lib/backend", () => ({ getBackend: () => ({ db: new Proxy({}, { get: () => () => Promise.resolve([]) }) }) }))

const at = new Date(2026, 8, 1)
const solution = {
  id: "s1", userId: "u1", clientId: "c1", engagementId: null, name: "Guest 360", kind: "product", target: null, status: "building", domain: null, stack: [],
  sections: {}, entities: [], relations: [], createdAt: at, updatedAt: at,
  steps: [
    { title: "Model the data", state: "done", fromMonth: "2026-06", toMonth: "2026-07", paidBy: null, goal: null },
    { title: "Load it", state: "now", fromMonth: "2026-08", toMonth: null, paidBy: null, goal: null },
  ],
} as never
const entry = {
  id: "j1", userId: "u1", solutionId: "s1", clientId: "c1", kind: "work", date: "2026-09-09", stepTitle: "Gone step", text: "Loaded the stores", decisions: [], links: [],
  next: null, source: null, createdAt: at, updatedAt: at,
} as never

afterEach(() => useSettingsStore.setState({ language: "en" }))

function open(language: "en" | "it", e: unknown = "new") {
  useSettingsStore.setState({ language })
  render(
    <LocaleProvider>
      <QueryClientProvider client={new QueryClient()}>
        <LogWorkDialog entry={e as never} session={1} solution={solution} userId="u1" entries={[]} engagements={[]} today="2026-09-15" onClose={() => {}} />
      </QueryClientProvider>
    </LocaleProvider>,
  )
  return screen.getByRole("dialog")
}
const text = (el: HTMLElement) => el.textContent!.replace(/[  ]/g, " ")

const CASES = [
  {
    language: "it" as const,
    title: "Registra lavoro",
    description: "Una voce del diario di Guest 360. È datata oggi se non cambi la data.",
    labels: ["Data", "Fatto", "Deciso", "Link", "Dopo", "Passo", "Tipo", "Ora", "Contratto", "Continua"],
    hints: ["Una decisione per riga. Ognuna compare come riga Decisione nel Diario.", "Una per riga: un indirizzo web, o un nome come PR #7."],
    step: "2. Load it (Adesso)",
    submit: "Registra lavoro",
    cancel: "Annulla",
    error: "Fatto: scrivi cosa è successo",
    editTitle: "Modifica sessione di lavoro",
    editDescription: "Voce del 2026-09-09 su Guest 360.",
    gone: "Gone step (non più sul percorso)",
    save: "Salva voce",
  },
  {
    language: "en" as const,
    title: "Log Work",
    description: "A journal entry on Guest 360. It is dated today unless you change the date.",
    labels: ["Date", "Did", "Decided", "Links", "Next", "Step", "Type", "Time", "Contract", "Continues"],
    hints: ["One decision per line. Each shows as its own Decision line in the Journal.", "One per line: a web address, or a name such as PR #7."],
    step: "2. Load it (Now)",
    submit: "Log Work",
    cancel: "Cancel",
    error: "Did: write what happened",
    editTitle: "Edit Work Session",
    editDescription: "Entry of 2026-09-09 on Guest 360.",
    gone: "Gone step (no longer on the road)",
    save: "Save Entry",
  },
]

describe.each(CASES)("Log Work under $language", (w) => {
  it("words a new session: title, description, labels, hints, the Now step and its buttons", () => {
    const dialog = open(w.language)
    expect(within(dialog).getByRole("heading", { name: w.title })).toBeInTheDocument()
    expect(dialog).toHaveAccessibleDescription(w.description)
    for (const label of w.labels) expect(within(dialog).getByLabelText(label)).toBeInTheDocument()
    for (const hint of w.hints) expect(text(dialog)).toContain(hint)
    expect(text(within(dialog).getByRole("combobox", { name: w.labels[5] }))).toBe(w.step)
    expect(within(dialog).getByRole("button", { name: w.cancel })).toBeInTheDocument()
    expect(within(dialog).getByRole("button", { name: w.submit })).toBeInTheDocument()
  })

  it("reads a form error in the language, led by the field's label", async () => {
    const dialog = open(w.language)
    fireEvent.click(within(dialog).getByRole("button", { name: w.submit }))
    expect(await within(dialog).findByRole("alert")).toHaveTextContent(w.error)
  })

  it("words an entry being edited, and a step that left the road", () => {
    const dialog = open(w.language, entry)
    expect(within(dialog).getByRole("heading", { name: w.editTitle })).toBeInTheDocument()
    expect(dialog).toHaveAccessibleDescription(w.editDescription)
    expect(text(within(dialog).getByRole("combobox", { name: w.labels[5] }))).toBe(w.gone)
    expect(within(dialog).getByRole("button", { name: w.save })).toBeInTheDocument()
  })
})

it("keeps a text over the limit and says so instead of cutting it", () => {
  const dialog = within(open("en"))
  const box = dialog.getByRole("textbox", { name: "Did" })
  expect(box).not.toHaveAttribute("maxlength")
  const long = "a".repeat(20_001)
  fireEvent.change(box, { target: { value: long } })
  fireEvent.click(dialog.getByRole("button", { name: "Log Work" }))
  expect(dialog.getByRole("alert")).toHaveTextContent("Did: at most 20,000 characters")
  expect(box).toHaveValue(long)
})
