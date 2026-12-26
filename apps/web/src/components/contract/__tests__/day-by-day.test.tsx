/**
 * Day by Day on the contract's page, over the mock backend: what it shows and what its form writes. The
 * grouping is lib/__tests__/day-by-day.test.ts.
 */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import { useSyncExternalStore } from "react"
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest"

import { LocaleProvider } from "@/components/locale-provider"
import { getBackend } from "@/lib/backend"
import { useSettingsStore } from "@/stores/settings-store"

import { ContractPage } from "../contract-page"

import type { CreateJournalEntryInput, Engagement } from "@/types"

const TODAY = "2026-12-20"
const user = vi.hoisted(() => ({ id: "" }))
const address = vi.hoisted(() => new Set<() => void>())

vi.mock("@/hooks/use-auth", () => ({ useAuth: () => ({ user }) }))
// The address bar, read back after the page writes it.
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  usePathname: () => "/contracts/e1",
  useSearchParams: () => {
    const search = useSyncExternalStore((tell) => (address.add(tell), () => address.delete(tell)), () => window.location.search)
    return new URLSearchParams(search)
  },
}))

const replaceState = window.history.replaceState.bind(window.history)
beforeAll(() => {
  vi.useFakeTimers({ toFake: ["Date"] })
  vi.setSystemTime(new Date(`${TODAY}T12:00:00`))
  window.history.replaceState = (...args) => {
    replaceState(...args)
    address.forEach((tell) => tell())
  }
})
afterAll(() => {
  vi.useRealTimers()
  window.history.replaceState = replaceState
})

const db = () => getBackend().db
let clientId: string
let contract: Engagement
let users = 0

const LONG = `The load retries.\n\n${"One missed file is normal on Mondays. ".repeat(8)}The end of the long text.`
const add = (input: Partial<CreateJournalEntryInput> & { date: string; text: string }) =>
  db().createJournalEntry(user.id, { clientId, engagementId: contract.id, ...input })
const journal = () => db().getJournal(user.id)
const hours = async () => (await db().getTimecards(user.id)).map((t) => [t.date, t.collaboratorId ? "them" : "you", t.hours]).sort()

beforeEach(async () => {
  user.id = `day-${++users}`
  replaceState(null, "", "/contracts/e1")
  clientId = (await db().createClient(user.id, { name: "Nordwind" })).id
  contract = await db().createEngagement(user.id, {
    clientId, name: "Product Graph", dailyRate: 520, vatApplicable: true, contractedDays: 80, defaultDaysPerMonth: 8, startMonth: "2026-10",
  })
})
afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  useSettingsStore.setState({ language: "en" })
})

async function show(language: "en" | "it" = "en") {
  useSettingsStore.setState({ language })
  render(
    <LocaleProvider>
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <ContractPage contractId={contract.id} />
      </QueryClientProvider>
    </LocaleProvider>,
  )
  return within(await screen.findByRole("region", { name: language === "it" ? "Giorno per giorno" : "Day by Day" }))
}
type Section = Awaited<ReturnType<typeof show>>

const press = (within_: Pick<Section, "getByRole">, name: string | RegExp) => fireEvent.click(within_.getByRole("button", { name }))
const type = (within_: Pick<Section, "getByRole">, name: string | RegExp, value: string) =>
  fireEvent.change(within_.getByRole("textbox", { name }), { target: { value } })
const form = (section: Section, name = "Add to a Day") => within(section.getByRole("group", { name }))
const openForm = (section: Section) => {
  // The section's own header button comes first; a contract with nothing logged has a second one.
  fireEvent.click(section.getAllByRole("button", { name: "Add to a Day" })[0])
  return form(section)
}
async function choose(within_: Pick<Section, "getByRole">, label: string, option: string | RegExp) {
  fireEvent.keyDown(within_.getByRole("combobox", { name: label }), { key: "Enter" })
  fireEvent.keyDown(await screen.findByRole("option", { name: option }), { key: "Enter" })
}
const TEXT = /^Text\./
const closed = (section: Section) => waitFor(() => expect(section.queryByRole("group", { name: "Add to a Day" })).not.toBeInTheDocument())

describe("Day by Day", () => {
  it("folds a long text until Read All, and Show Full Texts opens them all", async () => {
    await add({ date: "2026-12-16", text: LONG })
    await add({ date: "2026-12-17", text: LONG.replace("The end of", "Another end of") })
    const section = await show()
    expect(section.queryByText(/end of the long text/)).not.toBeInTheDocument()
    fireEvent.click(section.getAllByRole("button", { name: "Read All" })[1])
    expect(section.getByText(/The end of the long text/)).toBeInTheDocument()
    expect(section.queryByText(/Another end of/)).not.toBeInTheDocument()
    press(section, "Show Full Texts")
    expect(section.getByText(/Another end of/)).toBeInTheDocument()
    expect(section.queryByRole("button", { name: "Read All" })).not.toBeInTheDocument()
  })

  it("Continue opens the form linked to that entry, and saving it closes the thread", async () => {
    const left = await add({ date: "2026-11-18", text: "Category tree", next: "Review the tree" })
    const section = await show()
    expect(section.getByText("Still open, 32 days")).toBeInTheDocument()
    press(section, "Continue")
    const dialog = form(section)
    expect(dialog.getByRole("combobox", { name: "Continues" })).toHaveTextContent("18 Nov: Category tree")
    type(dialog, TEXT, "Reviewed with merchandising")
    press(dialog, "Save")
    await closed(section)
    expect((await journal()).find((e) => e.id !== left.id)).toMatchObject({
      follows: left.id, date: TODAY, engagementId: contract.id, clientId, solutionId: null, kind: "work", text: "Reviewed with merchandising",
    })
    await waitFor(() => expect(section.queryByText("Still open, 32 days")).not.toBeInTheDocument())
  })

  it("Drop It clears the next step", async () => {
    await add({ date: "2026-11-18", text: "Category tree", next: "Review the tree" })
    const section = await show()
    press(section, "Drop It")
    await waitFor(() => expect(section.queryByRole("button", { name: "Drop It" })).not.toBeInTheDocument())
    expect((await journal())[0].next).toBeNull()
  })

  it("Edit changes an entry, and Delete Entry asks first and joins the thread", async () => {
    const first = await add({ date: "2026-12-02", text: "First" })
    const second = await add({ date: "2026-12-03", text: "Second", follows: first.id, links: ["PR #7"] })
    const third = await add({ date: "2026-12-04", text: "Third", follows: second.id })
    const section = await show()
    press(section, "Edit Second")
    let dialog = form(section, "Edit Entry")
    expect(dialog.getByRole("combobox", { name: "Type" })).toBeDisabled()
    type(dialog, TEXT, "Second, corrected")
    press(dialog, "Save")
    await waitFor(() => expect(section.queryByRole("group", { name: "Edit Entry" })).not.toBeInTheDocument())
    expect((await journal()).find((e) => e.id === second.id)).toMatchObject({ text: "Second, corrected", links: ["PR #7"], follows: first.id })

    press(section, "Edit Second, corrected")
    dialog = form(section, "Edit Entry")
    press(dialog, "Delete Entry")
    const confirm = within(await screen.findByRole("alertdialog", { name: "Delete Entry" }))
    expect(await journal()).toHaveLength(3)
    press(confirm, "Delete Entry")
    await waitFor(async () => expect(await journal()).toHaveLength(2))
    expect((await journal()).find((e) => e.id === third.id)!.follows).toBe(first.id)
  })

  it("says the hours a day already has, and replaces that person's total", async () => {
    const giulia = await db().createCollaborator(user.id, { name: "Giulia Neri", type: "freelancer" })
    await db().setTimecard(user.id, { engagementId: contract.id, date: TODAY, hours: 4, notes: "Loader" })
    await db().setTimecard(user.id, { engagementId: contract.id, date: TODAY, hours: 3, collaboratorId: giulia.id })
    const section = await show()
    const dialog = openForm(section)
    expect(dialog.getByText(/This day already has 4 h/)).toBeInTheDocument()
    type(dialog, "Hours", "6")
    press(dialog, "Save")
    await closed(section)
    expect(await hours()).toEqual([[TODAY, "them", 3], [TODAY, "you", 6]])
    expect((await db().getTimecards(user.id)).find((t) => !t.collaboratorId)!.notes).toBe("Loader")
    expect(await journal()).toEqual([])
  })

  it("writes nothing when the hours are refused, and keeps both", async () => {
    const section = await show()
    const dialog = openForm(section)
    type(dialog, "Hours", "9")
    type(dialog, TEXT, "A long day")
    press(dialog, "Save")
    expect(await dialog.findByRole("alert")).toHaveTextContent("That makes 9 h on this client in one day: more than 8.")
    expect(await hours()).toEqual([])
    expect(await journal()).toEqual([])
    expect(dialog.getByRole("textbox", { name: "Hours" })).toHaveValue("9")
    expect(dialog.getByRole("textbox", { name: TEXT })).toHaveValue("A long day")
  })

  it.each([
    ["createJournalEntry", "The hours are saved. What happened was not: try again."],
    ["setTimecard", "What happened is saved. The hours were not: try again."],
  ] as const)("when %s fails, says what was saved and writes it once", async (method, message) => {
    const spies = { setTimecard: vi.spyOn(db(), "setTimecard"), createJournalEntry: vi.spyOn(db(), "createJournalEntry") }
    spies[method].mockRejectedValueOnce(new Error("offline"))
    const section = await show()
    const dialog = openForm(section)
    type(dialog, "Hours", "8")
    type(dialog, TEXT, "ERP export restarted")
    press(dialog, "Save")
    expect(await dialog.findByRole("alert")).toHaveTextContent(message)
    press(dialog, "Save")
    await closed(section)
    expect(await hours()).toEqual([[TODAY, "you", 8]])
    expect((await journal()).map((e) => e.text)).toEqual(["ERP export restarted"])
    const other = method === "setTimecard" ? spies.createJournalEntry : spies.setTimecard
    expect(other).toHaveBeenCalledTimes(1)
    expect(spies[method]).toHaveBeenCalledTimes(2)
  })

  it("asks for hours or what happened, and Save and Add Another keeps the date", async () => {
    const section = await show()
    const dialog = openForm(section)
    press(dialog, "Save")
    expect(await dialog.findByRole("alert")).toHaveTextContent("Add hours, what happened, or both.")
    fireEvent.change(dialog.getByLabelText("Date"), { target: { value: "2026-12-01" } })
    await choose(dialog, "Type", "Decision")
    type(dialog, TEXT, "Retry three times")
    press(dialog, "Save and Add Another")
    await waitFor(() => expect(dialog.getByRole("textbox", { name: TEXT })).toHaveValue(""))
    expect(dialog.getByLabelText("Date")).toHaveValue("2026-12-01")
    expect((await journal())[0]).toMatchObject({ kind: "decision", date: "2026-12-01", engagementId: contract.id })
  })

  it("files a call with the meetings, never in the journal, and Edit opens its dialog", async () => {
    const section = await show()
    const dialog = openForm(section)
    await choose(dialog, "Type", "Call")
    expect(dialog.queryByRole("combobox", { name: "Continues" })).not.toBeInTheDocument()
    await choose(dialog, "Contract status", "Green")
    type(dialog, TEXT, "Weekly status")
    press(dialog, "Save")
    await closed(section)
    expect((await db().getMeetings(user.id))[0]).toMatchObject({ engagementId: contract.id, clientId, health: "green", text: "Weekly status" })
    expect(await journal()).toEqual([])
    press(section, "Edit Weekly status")
    expect(await screen.findByRole("dialog", { name: /20 Dec/ })).toBeInTheDocument()
  })

  it("files an entry on the solution the contract builds", async () => {
    const solution = await db().createSolution(user.id, { name: "Knowledge Graph", clientId, engagementId: contract.id })
    const section = await show()
    const dialog = openForm(section)
    type(dialog, TEXT, "Kickoff")
    press(dialog, "Save")
    await closed(section)
    expect((await journal())[0]).toMatchObject({ solutionId: solution.id, engagementId: contract.id })
  })

  it("keeps what is typed when the form is asked for again", async () => {
    await add({ date: "2026-12-02", text: "First" })
    const section = await show()
    const dialog = openForm(section)
    type(dialog, TEXT, "Half written")
    press(section, "Edit First")
    expect(section.getByRole("alert")).toHaveTextContent("Save or cancel what you typed first.")
    expect(dialog.getByRole("textbox", { name: TEXT })).toHaveValue("Half written")
  })

  it("draws the open month, searches every month and opens one from Numbers", async () => {
    await add({ date: "2026-11-18", text: "Category tree" })
    await add({ date: "2026-12-02", text: "Loader" })
    const section = await show()
    expect(section.getByRole("heading", { name: "December 2026 · 8 days planned · 1 entry" })).toBeInTheDocument()
    expect(section.queryByText("Category tree")).not.toBeInTheDocument()
    fireEvent.change(section.getByRole("searchbox"), { target: { value: "categ" } })
    expect(section.getByRole("heading", { name: "“categ” in every month · 1" })).toBeInTheDocument()
    expect(section.getByRole("article", { name: "Wed 18 Nov" })).toHaveTextContent("Category tree")
    expect(window.location.search).not.toContain("categ")
    fireEvent.change(section.getByRole("searchbox"), { target: { value: "" } })

    const numbers = within(screen.getByRole("region", { name: "Numbers" }))
    fireEvent.click(numbers.getByRole("link", { name: /November/ }))
    expect(window.location.search).toBe("?month=2026-11")
    expect(section.getByText("Category tree")).toBeInTheDocument()
    expect(section.queryByText("Loader")).not.toBeInTheDocument()
    press(section, "Events")
    expect(window.location.search).toBe("?month=2026-11&kind=events")
    expect(section.getByText("Nothing matches.")).toBeInTheDocument()
  })

  it("says a decision was replaced, with a way to the one that stands", async () => {
    const old = await add({ date: "2026-11-02", text: "Link to categories", kind: "decision" })
    await add({ date: "2026-12-02", text: "Link to products", kind: "decision", replaces: old.id })
    replaceState(null, "", "/contracts/e1?month=2026-11")
    const section = await show()
    press(section, "Replaced by 2 Dec: Link to products")
    expect(window.location.search).toBe("?month=2026-12")
    expect(section.getByRole("article", { name: "Wed 2 Dec" })).toHaveTextContent("Link to products")
  })

  it("a contract with nothing logged says so and offers Add to a Day", async () => {
    const section = await show()
    expect(section.getByText("Nothing is logged on this contract yet.")).toBeInTheDocument()
    expect(section.getAllByRole("button", { name: "Add to a Day" })).toHaveLength(2)
  })

  it("reads in Italian", async () => {
    await add({ date: "2026-12-02", text: "Caricatore", next: "Rivedere l’albero" })
    const section = await show("it")
    for (const name of ["Continua", "Lascia perdere", "Mostra i testi interi", "Modifica Caricatore"]) {
      expect(section.getByRole("button", { name })).toBeInTheDocument()
    }
    fireEvent.click(section.getByRole("button", { name: "Aggiungi a un giorno" }))
    const dialog = within(section.getByRole("group", { name: "Aggiungi a un giorno" }))
    press(dialog, "Salva")
    expect(await dialog.findByRole("alert")).toHaveTextContent("Aggiungi le ore, cosa è successo, o entrambi.")
  })
})
