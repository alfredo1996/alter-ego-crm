/**
 * A solution's page, /solutions/[id], on made-up data (solution-fixtures.ts):
 * Nordwind Retail S.p.A.'s delivered product knowledge graph, 4 of 9 sections
 * written, on a contract whose newest status call was green. The router and
 * next/link are faked: Link here runs onNavigate as Next's does, then pushes.
 */
import { useCurrentRecordTitle } from "@alter-ego/ui/record-title"
import { Toaster } from "@alter-ego/ui/ui/toaster"
import { useViewParams } from "@alter-ego/ui/use-view-params"
import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { cleanup, fireEvent, render, renderHook, screen, waitFor, within } from "@testing-library/react"
import { format } from "date-fns"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"



import { SolutionPage } from "../solution-page"
import { CHURN, DATA, GRAPH, ROAD, SEARCH, solution } from "./solution-fixtures"

import type { JournalEntry, Meeting } from "@/types"
import type { MouseEvent, ReactNode } from "react"

const writes = vi.hoisted(() => ({
  updateSolution: vi.fn(async () => ({})),
  createTask: vi.fn(async () => ({ id: "new-task" })),
  deleteSolution: vi.fn(async () => {}),
  createJournalEntry: vi.fn(async () => ({})),
  updateJournalEntry: vi.fn(async () => ({})),
  deleteJournalEntry: vi.fn(async () => {}),
}))
const push = vi.hoisted(() => vi.fn())
const nav = vi.hoisted(() => ({ search: "", path: "/solutions/s4", replace: vi.fn() }))
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push, replace: nav.replace }),
  usePathname: () => nav.path,
  useSearchParams: () => new URLSearchParams(nav.search),
}))
vi.mock("next/link", () => ({
  default: ({ href, onNavigate, children, ...rest }: { href: string; onNavigate?: (e: { preventDefault: () => void }) => void; children: ReactNode }) => (
    <a
      href={href}
      {...rest}
      onClick={(e: MouseEvent) => {
        e.preventDefault()
        let kept = false
        onNavigate?.({ preventDefault: () => (kept = true) })
        if (!kept) push(href)
      }}
    >
      {children}
    </a>
  ),
}))
vi.mock("@/hooks/use-auth", () => ({ useAuth: () => ({ user: { id: "u1" } }) }))
vi.mock("@/lib/backend", () => ({
  getBackend: () => ({
    db: new Proxy(
      {},
      {
        get: (_db, method) =>
          writes[method as keyof typeof writes] ?? (() => Promise.resolve(DATA[String(method)] ?? [])),
      },
    ),
  }),
}))

// happy-dom never lays out: each observer is told 600 px at once, so the data model graph draws.
beforeEach(() => {
  nav.search = ""
  nav.replace.mockClear()
  push.mockClear()
  Object.values(writes).forEach((w) => w.mockClear())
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
afterEach(() => vi.unstubAllGlobals())

const type = (field: HTMLElement, value: string) => fireEvent.change(field, { target: { value } })

/** The page of solution `id`, once its data is in. */
async function show(id = "s1") {
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <SolutionPage id={id} />
      <Toaster />
    </QueryClientProvider>,
  )
  return screen.findByRole("heading", { level: 1 })
}

async function pick(combobox: HTMLElement, option: string) {
  fireEvent.keyDown(combobox, { key: "Enter" })
  fireEvent.keyDown(await screen.findByRole("option", { name: option }), { key: "Enter" })
}

const graph = (name: string) => screen.getByRole("img", { name: `Data model graph: ${name}` })
const button = (name: string) => screen.getByRole("button", { name })

describe("a solution's page", () => {
  it("heads it with the way back, its status and domain, its client, contract and stack", async () => {
    expect(await show()).toHaveTextContent("Product knowledge graph")
    const back = screen.getByRole("link", { name: "Back to Solutions" })
    expect(back).toHaveAttribute("href", "/solutions")
    expect(back.parentElement).toHaveTextContent("Back to Solutions/Nordwind Retail S.p.A.")
    expect(screen.getByText("Delivered")).toHaveClass("bg-success-soft")
    expect(screen.getByText("retail")).toBeInTheDocument()
    // The contract's newest stated status, and the newest call even when it stated none.
    const line = screen.getByRole("link", { name: "Product graph" }).parentElement!
    expect(line).toHaveTextContent(/^Product graph · green on 9 Oct 2026$/)
    expect(line.parentElement!.querySelector("[aria-hidden]")).toHaveClass("bg-success")
    // The year shows once it is not this one (its own test below): either way the line reads true.
    expect(screen.getByText(/^Last meeting 12 Oct( 2026)? · updated 1 Oct( 2026)?$/)).toBeInTheDocument()
    for (const tag of GRAPH.stack) expect(screen.getByText(tag)).toBeInTheDocument()
    expect(button("Edit Details")).toBeInTheDocument()
    expect(button("More actions")).toBeInTheDocument()
  })

  it("dates the last meeting as it dates the update: with the year, once it is not this one", async () => {
    // Only Date: React Query and Radix keep their real timers.
    vi.useFakeTimers({ toFake: ["Date"], now: new Date(2027, 0, 5) })
    try {
      await show()
      expect(screen.getByText("Last meeting 12 Oct 2026 · updated 1 Oct 2026")).toBeInTheDocument()
    } finally {
      vi.useRealTimers()
    }
  })

  it("says how much is written, links what is still to write, and lists the sections in reading order", async () => {
    await show()
    expect(screen.getByText("4 of 7 sections written")).toBeInTheDocument()
    const still = screen.getByText(/^Still to write:/, { selector: "span" })
    expect(within(still).getAllByRole("link").map((a) => [a.textContent, a.getAttribute("href")])).toEqual([
      ["Results", "#results"],
      ["Data Model", "#model"],
      ["Architecture", "#architecture"],
    ])
    // A phone's short version goes to the first of them.
    expect(screen.getByRole("link", { name: "Still to write: 3" })).toHaveAttribute("href", "#results")

    const index = screen.getByRole("navigation", { name: "Sections" })
    expect(within(index).getAllByRole("link").map((a) => a.getAttribute("aria-label"))).toEqual([
      "Purpose and Target",
      "KPIs",
      "Results (empty)",
      "Data Model (empty)",
      "Requirements",
      "Data Sources",
      "Architecture (empty)",
    ])
    expect(within(index).getByRole("link", { name: "Purpose and Target" })).toHaveAttribute("aria-current", "location")
    expect(screen.getAllByRole("heading", { level: 2 }).map((h) => h.textContent)).toEqual([
      "Roadmap", "No steps yet", "Journal", "What We Know", "Purpose and Target", "KPIs", "Results", "Data Model", "Requirements", "Data Sources", "Architecture",
    ])
    // Each section is the anchor its index link names, and plain text is a paragraph per line: no Markdown.
    expect(document.getElementById("purpose")).toHaveAccessibleName("Purpose and Target")
    expect(screen.getByText("One graph for the catalog,").tagName).toBe("P")
    expect(screen.getByText("so search and merchandising read the same products.").tagName).toBe("P")
  })

  it("shows an unwritten section as one dashed prompt, its question and its Write button", async () => {
    await show()
    const results = document.getElementById("results")!
    expect(results).toHaveAccessibleName("Results")
    expect(results).toHaveTextContent("What did it deliver, which numbers did it reach, and what would you do differently?")
    expect(results).toHaveTextContent("The section pre-sales reads first. Not written yet.")
    // Pre-sales reads Results first: its Write is the one filled button.
    expect(within(results).getByRole("button", { name: "Write Results" })).toHaveClass("bg-primary")
    const architecture = document.getElementById("architecture")!
    expect(architecture).toHaveTextContent("Which components are there, who talks to whom, and where does each one run?")
    expect(within(architecture).getByRole("button", { name: "Write Architecture" })).not.toHaveClass("bg-primary")
    // What it measured beside what it delivered.
    expect(document.getElementById("kpis")!.parentElement).toBe(results.parentElement)
  })

  it("shows a written section's text with a pencil to edit it, a leading label in bold", async () => {
    await show()
    const kpis = document.getElementById("kpis")!
    expect(kpis).toHaveTextContent("Search time: from 4 s to 1 s")
    expect(within(kpis).getByText("Search time:").tagName).toBe("STRONG")
    expect(within(kpis).getByRole("button", { name: "Edit KPIs" })).toHaveTextContent("")
  })

  it("edits in place: the question over the textbox, Unsaved changes by the heading", async () => {
    await show()
    fireEvent.click(button("Edit Requirements"))
    const text = screen.getByRole("textbox", { name: "Requirements" })
    expect(text).toHaveAccessibleDescription("What did it have to do, point by point, and under which constraints?")
    expect(text).toHaveValue("Nightly load from the ERP")
    expect(screen.queryByRole("button", { name: "Edit Requirements" })).not.toBeInTheDocument()
    const heading = screen.getByRole("heading", { level: 2, name: "Requirements" })
    expect(heading.parentElement).not.toHaveTextContent("Unsaved changes")
    type(text, "Nightly load from the ERP\nBy 6 am")
    expect(heading.parentElement).toHaveTextContent("Unsaved changes")
  })

  it("shows a dated History as a timeline, newest first; Add an Entry opens it with a line for today", async () => {
    const stored = DATA.getSolutions
    const history = "2026-02-10 Kickoff\n2026-07-15 Go-live.\nAfter the store pilot."
    DATA.getSolutions = [{ ...GRAPH, sections: { ...GRAPH.sections, history } }, CHURN, SEARCH]
    vi.useFakeTimers({ toFake: ["Date"], now: new Date(2026, 9, 15) })
    try {
      await show()
      const section = document.getElementById("history")!
      expect(within(section).getAllByRole("listitem").map((li) => li.textContent)).toEqual([
        "2026-07-15Go-live.\nAfter the store pilot.",
        "2026-02-10Kickoff",
      ])
      fireEvent.click(within(section).getByRole("button", { name: "Add an Entry" }))
      expect(screen.getByRole("textbox", { name: "History" })).toHaveValue(`${history}\n2026-10-15 `)
      expect(section).toHaveTextContent("One line per entry, opening on its date: 2026-07-15 Go-live.")
      // The line for today alone is no change, and saving it untouched writes no empty entry.
      expect(section).not.toHaveTextContent("Unsaved changes")
      fireEvent.click(within(section).getByRole("button", { name: "Save History" }))
      await waitFor(() => expect(writes.updateSolution).toHaveBeenCalledWith("u1", "s1", { sections: { history } }))
    } finally {
      vi.useRealTimers()
      DATA.getSolutions = stored
    }
  })

  it("shows a History that does not open on a date as written", async () => {
    const stored = DATA.getSolutions
    DATA.getSolutions = [{ ...GRAPH, sections: { ...GRAPH.sections, history: "Kickoff in February.\n2026-07-15 Go-live." } }, CHURN, SEARCH]
    try {
      await show()
      const section = document.getElementById("history")!
      expect(within(section).queryAllByRole("listitem")).toHaveLength(0)
      expect(within(section).getByText("Kickoff in February.").tagName).toBe("P")
      expect(within(section).getByText("2026-07-15 Go-live.").tagName).toBe("P")
    } finally {
      DATA.getSolutions = stored
    }
  })

  it("says so for a solution that is gone, with the way back", async () => {
    expect(await show("gone")).toHaveTextContent("Solution not found")
    expect(screen.getByRole("link", { name: "Back to Solutions" })).toHaveAttribute("href", "/solutions")
  })

  it("names a pre-sales solution's missing contract, and opens an empty model on its Entities", async () => {
    await show("s2")
    expect(screen.getByText("Pre-sales")).toBeInTheDocument()
    expect(screen.getByRole("tab", { name: "Entities" })).toHaveAttribute("aria-selected", "true")
    expect(button("Save Data Model")).toBeInTheDocument()
  })

  it("shows the graph first, and Save Data Model only beside the tables or a change", async () => {
    await show()
    expect(screen.getByRole("tab", { name: "Graph" })).toHaveAttribute("aria-selected", "true")
    expect(screen.queryByRole("button", { name: "Save Data Model" })).not.toBeInTheDocument()
    // Radix selects a tab on mousedown.
    fireEvent.mouseDown(screen.getByRole("tab", { name: "Relations" }))
    expect(screen.getByRole("tab", { name: "Relations" })).toHaveAttribute("aria-selected", "true")
    expect(button("Save Data Model")).toBeInTheDocument()
  })
})

describe("its sections and data model", () => {
  it("saves one section alone, with its own Save", async () => {
    await show()
    fireEvent.click(button("Write Architecture"))
    const text = screen.getByRole("textbox", { name: "Architecture" })
    expect(text).toHaveAccessibleDescription(/^Which components are there/)
    type(text, "Kafka into Neo4j, GDS nightly")
    expect(screen.getByText("29 / 20,000")).toBeInTheDocument()
    expect(screen.getByText("Unsaved changes")).toBeInTheDocument()
    fireEvent.click(button("Save Architecture"))
    await waitFor(() =>
      expect(writes.updateSolution).toHaveBeenCalledWith("u1", "s1", { sections: { architecture: "Kafka into Neo4j, GDS nightly" } }),
    )
  })

  it("saves an emptied section as null", async () => {
    await show()
    fireEvent.click(button("Edit KPIs"))
    type(screen.getByRole("textbox", { name: "KPIs" }), "  ")
    fireEvent.click(button("Save KPIs"))
    await waitFor(() => expect(writes.updateSolution).toHaveBeenCalledWith("u1", "s1", { sections: { kpis: null } }))
  })

  it("writes the modelling choices as the Data Model section, inside its card, with a Save of their own", async () => {
    await show()
    const card = document.getElementById("model")!
    fireEvent.mouseDown(screen.getByRole("tab", { name: "Entities" }))
    fireEvent.click(within(card).getByRole("button", { name: "Write Modelling Choices" }))
    type(within(card).getByRole("textbox", { name: "Modelling choices" }), "Product is the hub")
    // Beside the tables' Save Data Model, never named as it.
    expect(within(card).getAllByRole("button", { name: /^Save/ }).map((b) => b.getAttribute("aria-label") ?? b.textContent)).toEqual([
      "Save Data Model",
      "Save Modelling Choices",
    ])
    fireEvent.click(within(card).getByRole("button", { name: "Save Modelling Choices" }))
    await waitFor(() => expect(writes.updateSolution).toHaveBeenCalledWith("u1", "s1", { sections: { model: "Product is the hub" } }))
  })

  it("leaves focus in the tables when Modelling choices finishes saving", async () => {
    let done = () => {}
    writes.updateSolution.mockImplementationOnce(() => new Promise((resolve) => (done = () => resolve({}))))
    await show()
    const card = document.getElementById("model")!
    fireEvent.mouseDown(screen.getByRole("tab", { name: "Entities" }))
    fireEvent.click(within(card).getByRole("button", { name: "Write Modelling Choices" }))
    type(within(card).getByRole("textbox", { name: "Modelling choices" }), "Product is the hub")
    fireEvent.click(within(card).getByRole("button", { name: "Save Modelling Choices" }))
    // Typing in a table while it saves: the save closing its editor must not pull focus away.
    const entity = screen.getByRole("textbox", { name: "Entity 1 name" })
    entity.focus()
    await waitFor(() => expect(writes.updateSolution).toHaveBeenCalled())
    done()
    await waitFor(() => expect(within(card).queryByRole("textbox", { name: "Modelling choices" })).not.toBeInTheDocument())
    expect(entity).toHaveFocus()
  })

  it("refuses a relation to a removed entity before writing anything", async () => {
    await show()
    const remove = button("Remove entity 2")
    remove.focus()
    fireEvent.click(remove)
    // The last row gone, focus goes up a row, not to the page's top.
    expect(button("Remove entity 1")).toHaveFocus()
    expect(screen.getByRole("combobox", { name: "Relation 1 To" }).textContent).toBe("To")
    fireEvent.click(button("Save Data Model"))
    expect(await screen.findByRole("alert")).toHaveTextContent("Relation 1: pick an entity at each end")
    expect(writes.updateSolution).not.toHaveBeenCalled()
  })

  it("keeps a renamed entity's relations, even typed through another entity's name, and saves both tables together", async () => {
    await show()
    // "Product Line", a keystroke at a time, is "Product" for a moment: entity 1's name.
    const name = screen.getByRole("textbox", { name: "Entity 2 name" })
    for (let n = 1; n <= "Product Line".length; n++) type(name, "Product Line".slice(0, n))
    type(screen.getByRole("textbox", { name: "Entity 1 notes" }), "One per SKU")
    expect(screen.getByRole("combobox", { name: "Relation 1 To" })).toHaveTextContent("Product Line")
    // The graph draws the saved model, and says so while the draft differs.
    expect(screen.getByText("The graph shows the saved model.")).toBeInTheDocument()
    fireEvent.click(button("Save Data Model"))
    await waitFor(() =>
      expect(writes.updateSolution).toHaveBeenCalledWith("u1", "s1", {
        entities: [
          { name: "Product", source: "SAP MARA", notes: "One per SKU" },
          { name: "Product Line", source: null, notes: "From the merchandising tree" },
        ],
        relations: [{ from: "Product", to: "Product Line", type: "IN_CATEGORY" }],
      }),
    )
  })

  it("draws the saved model, not the draft, and the new one once Save Data Model lands", async () => {
    await show()
    expect(graph("2 entities, 1 relation")).toHaveTextContent(/ProductSAP MARA/)
    fireEvent.click(button("Add Entity"))
    type(screen.getByRole("textbox", { name: "Entity 3 name" }), "Brand")
    expect(graph("2 entities, 1 relation")).not.toHaveTextContent("Brand")
    const stored = DATA.getSolutions
    // What the save writes, as the list refetched after it reads it back.
    DATA.getSolutions = [{ ...GRAPH, entities: [...GRAPH.entities, { name: "Brand", source: null, notes: null }] }, CHURN, SEARCH]
    try {
      fireEvent.click(button("Save Data Model"))
      await waitFor(() => expect(graph("3 entities, 1 relation")).toHaveTextContent("Brand"))
      expect(screen.getByText("3 entities · 1 relation")).toBeInTheDocument()
      expect(screen.queryByText("The graph shows the saved model.")).not.toBeInTheDocument()
    } finally {
      DATA.getSolutions = stored
    }
  })

  it("keeps each save's outcome when two overlap: the second closes its editor, the first still reports its failure", async () => {
    let fail = (_e: Error) => {}
    writes.updateSolution.mockImplementationOnce(() => new Promise((_resolve, reject) => (fail = reject)))
    await show()
    fireEvent.click(button("Edit Purpose and Target"))
    fireEvent.click(button("Edit Requirements"))
    type(screen.getByRole("textbox", { name: "Purpose and Target" }), "One graph")
    type(screen.getByRole("textbox", { name: "Requirements" }), "Nightly load, by 6 am")
    fireEvent.click(button("Save Purpose and Target"))
    fireEvent.click(button("Save Requirements"))
    await waitFor(() => expect(screen.queryByRole("textbox", { name: "Requirements" })).not.toBeInTheDocument())
    expect(button("Save Purpose and Target")).toBeDisabled()
    fail(new Error("offline"))
    expect(await screen.findByRole("alert")).toHaveTextContent("Save failed. Try again.")
    expect(screen.getByRole("textbox", { name: "Purpose and Target" })).toHaveValue("One graph")
  })

  it("puts focus back on the section's button after Save or Cancel, and on Add Relation after the last relation goes", async () => {
    await show()
    fireEvent.click(button("Write Architecture"))
    type(screen.getByRole("textbox", { name: "Architecture" }), "Kafka into Neo4j")
    const save = button("Save Architecture")
    save.focus()
    fireEvent.click(save)
    await waitFor(() => expect(button("Write Architecture")).toHaveFocus())

    fireEvent.click(button("Write Results"))
    const cancel = button("Cancel")
    cancel.focus()
    fireEvent.click(cancel)
    expect(button("Write Results")).toHaveFocus()

    const remove = button("Remove relation 1")
    remove.focus()
    fireEvent.click(remove)
    expect(button("Add Relation")).toHaveFocus()
  })

  it("follows a data model another writer changed while the draft is untouched", async () => {
    await show()
    expect(graph("2 entities, 1 relation")).toBeInTheDocument()
    const stored = DATA.getSolutions
    DATA.getSolutions = [{ ...GRAPH, entities: [...GRAPH.entities, { name: "Brand", source: null, notes: null }] }, CHURN, SEARCH]
    try {
      // Any save refetches the list; here a section's brings the other writer's entity.
      fireEvent.click(button("Write Architecture"))
      type(screen.getByRole("textbox", { name: "Architecture" }), "Kafka into Neo4j")
      fireEvent.click(button("Save Architecture"))
      expect(await screen.findByRole("textbox", { name: "Entity 3 name" })).toHaveValue("Brand")
      expect(screen.queryByText("Unsaved changes")).not.toBeInTheDocument()
      expect(graph("3 entities, 1 relation")).toHaveTextContent("Brand")
    } finally {
      DATA.getSolutions = stored
    }
  })
})

describe("leaving with unsaved edits", () => {
  it("lets a reload or a closed tab ask first only while something is unsaved", async () => {
    await show()
    const unload = () => {
      const e = new Event("beforeunload", { cancelable: true })
      window.dispatchEvent(e)
      return e.defaultPrevented
    }
    expect(unload()).toBe(false)
    fireEvent.click(button("Write Results"))
    type(screen.getByRole("textbox", { name: "Results" }), "Under a second")
    expect(unload()).toBe(true)
    fireEvent.click(button("Cancel"))
    expect(unload()).toBe(false)
  })

  it("asks before the breadcrumb leaves: Keep Editing stays, Discard Changes goes", async () => {
    await show()
    fireEvent.click(button("Add Entity"))
    fireEvent.click(screen.getByRole("link", { name: "Back to Solutions" }))
    let ask = await screen.findByRole("alertdialog", { name: "Discard Changes" })
    fireEvent.click(within(ask).getByRole("button", { name: "Keep Editing" }))
    await waitFor(() => expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument())
    expect(push).not.toHaveBeenCalled()
    expect(screen.getByRole("textbox", { name: "Entity 3 name" })).toBeInTheDocument()

    fireEvent.click(screen.getByRole("link", { name: "Back to Solutions" }))
    ask = await screen.findByRole("alertdialog", { name: "Discard Changes" })
    fireEvent.click(within(ask).getByRole("button", { name: "Discard Changes" }))
    expect(push).toHaveBeenCalledWith("/solutions")
  })

  it("leaves at once with nothing unsaved", async () => {
    await show()
    fireEvent.click(screen.getByRole("link", { name: "Back to Solutions" }))
    expect(push).toHaveBeenCalledWith("/solutions")
    expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument()
  })
})

describe("Edit Details and Delete Solution", () => {
  const TAKEN = 'Nordwind Retail S.p.A. already has a solution named "Product knowledge graph".'

  async function rename(id: string, name: string) {
    await show(id)
    fireEvent.click(button("Edit Details"))
    const dialog = await screen.findByRole("dialog", { name: "Edit Solution" })
    type(within(dialog).getByLabelText("Name"), name)
    fireEvent.click(within(dialog).getByRole("button", { name: "Save Changes" }))
    return dialog
  }

  it("refuses renaming one to another of the client's names, and writes nothing", async () => {
    const dialog = await rename("s2", "Product Knowledge Graph")
    expect(await within(dialog).findByText(TAKEN)).toHaveAttribute("role", "alert")
    expect(writes.updateSolution).not.toHaveBeenCalled()
  })

  it("lets a solution take its own name in another case", async () => {
    await rename("s1", "PRODUCT KNOWLEDGE GRAPH")
    await waitFor(() => expect(writes.updateSolution).toHaveBeenCalledWith("u1", "s1", { name: "PRODUCT KNOWLEDGE GRAPH" }))
  })

  it("edits the kind and the target from Edit Details", async () => {
    await show("s1")
    fireEvent.click(button("Edit Details"))
    const dialog = await screen.findByRole("dialog", { name: "Edit Solution" })
    expect(within(dialog).getByRole("combobox", { name: "Kind" })).toHaveTextContent("Product")
    type(within(dialog).getByLabelText("Target (optional)"), "One graph for every channel")
    await pick(within(dialog).getByRole("combobox", { name: "Kind" }), "Advisory")
    fireEvent.click(within(dialog).getByRole("button", { name: "Save Changes" }))
    await waitFor(() => expect(writes.updateSolution).toHaveBeenCalledWith("u1", "s1", { kind: "advisory", target: "One graph for every channel" }))
  })

  it("checks the name only when it changes: one of a same-named pair saved before the rule still saves its status", async () => {
    const stored = DATA.getSolutions
    DATA.getSolutions = [GRAPH, CHURN, { ...SEARCH, name: "product knowledge graph" }]
    try {
      await show("s2")
      fireEvent.click(button("Edit Details"))
      const dialog = await screen.findByRole("dialog", { name: "Edit Solution" })
      await pick(within(dialog).getByRole("combobox", { name: "Status" }), "Delivered")
      fireEvent.click(within(dialog).getByRole("button", { name: "Save Changes" }))
      await waitFor(() => expect(writes.updateSolution).toHaveBeenCalledWith("u1", "s2", { status: "delivered" }))
    } finally {
      DATA.getSolutions = stored
    }
  })

  it("puts focus back on More after Edit Details from its menu (a phone's way in) closes", async () => {
    await show()
    fireEvent.keyDown(button("More actions"), { key: "Enter" })
    fireEvent.click(await screen.findByRole("menuitem", { name: "Edit Details" }))
    const dialog = await screen.findByRole("dialog", { name: "Edit Solution" })
    fireEvent.click(within(dialog).getByRole("button", { name: "Cancel" }))
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument())
    await waitFor(() => expect(button("More actions")).toHaveFocus())
  })

  it.each([
    ["one on no contract, one on a contract", [null, "e1"], "1 journal entry only on this solution is deleted with it. 1 journal entry stays on its contract."],
    ["all on a contract", ["e1", "e1"], "This can't be undone. 2 journal entries stay on their contract."],
  ])("says which journal entries go with the solution and which stay: %s", async (_, contracts, said) => {
    const stored = DATA.getJournal
    DATA.getJournal = contracts.map((engagementId, i) => ({
      id: `j${i}`, solutionId: "s1", engagementId, clientId: "c1", kind: "work", date: "2026-10-01", text: "Did.", decisions: [], links: [], createdAt: new Date(),
    }))
    try {
      await show()
      fireEvent.keyDown(button("More actions"), { key: "Enter" })
      fireEvent.click(await screen.findByRole("menuitem", { name: "Delete Solution" }))
      expect(await screen.findByRole("alertdialog", { name: "Delete Solution" })).toHaveTextContent(said)
    } finally {
      DATA.getJournal = stored
    }
  })

  it("deletes from More after Delete Solution, goes back to the catalog and says so", async () => {
    await show()
    // Radix opens a menu on pointerdown, or on Enter from the keyboard.
    fireEvent.keyDown(button("More actions"), { key: "Enter" })
    fireEvent.click(await screen.findByRole("menuitem", { name: "Delete Solution" }))
    const confirm = await screen.findByRole("alertdialog", { name: "Delete Solution" })
    fireEvent.click(within(confirm).getByRole("button", { name: "Delete Solution" }))
    await waitFor(() => expect(writes.deleteSolution).toHaveBeenCalledWith("u1", "s1"))
    await waitFor(() => expect(push).toHaveBeenCalledWith("/solutions"))
    expect((await screen.findAllByText('Solution "Product knowledge graph" deleted.'))[0]).toBeInTheDocument()
  })
})

/** Shows solution `s` (the catalog's other solutions beside it) and runs `body`; the stored list is put back after. */
async function withSolution(s: ReturnType<typeof solution>, body: () => Promise<void>) {
  const stored = DATA.getSolutions
  DATA.getSolutions = [s, CHURN, SEARCH]
  try {
    await show(s.id)
    await body()
  } finally {
    DATA.getSolutions = stored
  }
}
/** The steps the last updateSolution wrote. */
const wroteSteps = () =>
  (writes.updateSolution.mock.calls.at(-1) as unknown as unknown[]).find((a): a is { steps: { title: string; state: string }[] } => !!a && typeof a === "object" && "steps" in a)!.steps

describe("an Advisory", () => {
  const advisory = solution({ id: "s5", clientId: "c1", name: "Month-end tuning", kind: "advisory" })

  it("shows its three sections and Add Section for the others", async () => {
    await withSolution(advisory, async () => {
      expect(screen.getAllByRole("heading", { level: 2 }).map((h) => h.textContent)).toEqual([
        "Roadmap", "No steps yet", "Journal", "What We Know", "Purpose and Target", "KPIs", "Results and Lessons",
      ])
      expect(screen.getByText("0 of 3 sections written")).toBeInTheDocument()
      fireEvent.keyDown(button("Add Section"), { key: "Enter" })
      expect((await screen.findAllByRole("menuitem")).map((m) => m.textContent)).toEqual(["Requirements", "Data Sources", "Data Model", "Architecture"])
      fireEvent.click(screen.getByRole("menuitem", { name: "Architecture" }))
      expect(await screen.findByRole("textbox", { name: "Architecture" })).toBeInTheDocument()
    })
  })

  it("keeps a section that holds text, without offering it again", async () => {
    await withSolution({ ...advisory, sections: { ...advisory.sections, requirements: "Nightly load" } }, async () => {
      expect(screen.getByRole("heading", { level: 2, name: "Requirements" })).toBeInTheDocument()
      fireEvent.keyDown(button("Add Section"), { key: "Enter" })
      expect((await screen.findAllByRole("menuitem")).map((m) => m.textContent)).toEqual(["Data Sources", "Data Model", "Architecture"])
    })
  })
})

describe("Steps and History", () => {
  it("show only while they hold text", async () => {
    await show()
    expect(screen.queryByRole("heading", { level: 2, name: "Steps" })).not.toBeInTheDocument()
    expect(screen.queryByRole("heading", { level: 2, name: "History" })).not.toBeInTheDocument()
  })

  it("show with their text, and Steps stays editable", async () => {
    await withSolution({ ...GRAPH, sections: { ...GRAPH.sections, steps: "1. Load the ERP", history: "2026-07-15 Go-live." } }, async () => {
      expect(screen.getByRole("heading", { level: 2, name: "Steps" })).toBeInTheDocument()
      expect(screen.getByText("1. Load the ERP")).toBeInTheDocument()
      expect(screen.getByRole("heading", { level: 2, name: "History" })).toBeInTheDocument()
      expect(button("Edit Steps")).toBeInTheDocument()
    })
  })
})

describe("the road", () => {
  const roadOf = () => screen.getByRole("heading", { level: 2, name: "Roadmap" }).closest("section")!
  const nowCard = () => screen.getByRole("heading", { level: 2, name: "MVP on the client's server" }).closest("section")!
  afterEach(() => vi.useRealTimers())

  it("draws a rail of markers, each step with its months and what pays for it, ending at the target", async () => {
    // Before the Now step's last month is past, so it says nothing is late.
    vi.useFakeTimers({ toFake: ["Date"], now: new Date(2026, 10, 1) })
    await withSolution(ROAD, async () => {
      expect(screen.getByText("Step 2 of 5")).toBeInTheDocument()
      const items = within(roadOf()).getAllByRole("listitem")
      expect(items.map((li) => li.textContent)).toEqual([
        "Done · Aug 2026Step 1: Proof of concept15 questions answeredContract · closed",
        "Now · Oct – Nov 2026Step 2: MVP on the client's server6.5 of 11 days usedContract · active",
        "3Next · From Jan 2027Step 3: Front-desk guest card15 daysOpportunity · Proposal",
        "4Later · From Mar 2027Step 4: Campaign segments15 daysOpportunity · Lead",
        "5Later · From Jun 2027Step 5: Offers assistantOpportunity · Lost",
        "TargetOne guest record on the front desk's screen.",
      ])
      expect(within(items[1]).getByRole("button")).toHaveAttribute("aria-current", "step")
      // The target ends the road on a phone too, and is no button: only steps open Edit Step.
      expect(items[5]).not.toHaveClass("max-sm:hidden")
      expect(within(items[5]).queryByRole("button")).not.toBeInTheDocument()
      // Later steps are dashed, and the rail runs vertically below sm.
      expect(items[3].querySelector("[data-marker]")).toHaveClass("border-dashed")
      expect(roadOf().querySelector("ol")).toHaveClass("flex-col")
    })
  })

  it("keeps the Now card neutral: only its label is sky, its title is the card's heading", async () => {
    await withSolution(ROAD, async () => {
      const card = nowCard()
      expect(card).not.toHaveClass("border-info")
      expect(card).not.toHaveClass("bg-info-soft/60")
      expect(within(card).getByText("Now · Step 2")).toHaveClass("text-info-soft-foreground")
      expect(within(card).getByText("Runs every night on their server.")).not.toHaveClass("text-info-soft-foreground")
      expect(within(card).getByRole("heading", { level: 2 })).toHaveTextContent("MVP on the client's server")
    })
  })

  it("gives the Now card the contract's days as the client page counts them, its last call and its open tasks", async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: new Date(2026, 10, 1) })
    await withSolution(ROAD, async () => {
      const card = nowCard()
      expect(within(card).getByText("6.5 of 11 days used")).toBeInTheDocument()
      expect(within(card).getByRole("progressbar", { name: "Days used" })).toHaveAttribute("aria-valuenow", "59")
      expect(within(card).getByText("Runs every night on their server.")).toBeInTheDocument()
      // The date of the last call (a later one that stated no health), then the newest stated health in the app's words.
      expect(within(card).getByRole("link", { name: "Guest MVP" }).parentElement).toHaveTextContent("Contract · Guest MVP · active · last call 25 Oct 2026")
      expect(within(card).getByText("At Risk")).toBeInTheDocument()
      expect(within(card).getAllByRole("listitem").map((li) => li.textContent)).toEqual(["Back up and restore12 Nov", "Handover session20 Nov"])
      expect(within(card).getByRole("link", { name: "Open in Tasks" })).toHaveAttribute("href", expect.stringMatching(/^\/tasks\?client=c1&contract=/))
    })
  })

  it("counts an hourly contract in hours, and calls it over budget by the client page's rule", async () => {
    const hourly = solution({ ...ROAD, id: "s6", engagementId: "e5", steps: ROAD.steps.map((x, i) => (i === 1 ? { ...x, paidBy: { type: "contract" as const, id: "e5" } } : x)) })
    await withSolution(hourly, async () => {
      const card = nowCard()
      expect(within(card).getByText("44 of 40 hours used")).toBeInTheDocument()
      expect(within(card).getByRole("progressbar", { name: "Hours used" }).firstElementChild).toHaveClass("bg-danger")
    })
    cleanup()
    await withSolution(ROAD, async () => {
      expect(within(nowCard()).getByRole("progressbar", { name: "Days used" }).firstElementChild).toHaveClass("bg-primary")
    })
  })

  it("puts the Now card and Next Steps side by side from lg up", async () => {
    await withSolution(ROAD, async () => {
      const grid = nowCard().parentElement!
      expect(grid).toHaveClass("lg:grid-cols-2")
      expect(grid).toContainElement(screen.getByRole("heading", { level: 2, name: "Next Steps in the Pipeline" }))
    })
  })

  it("lists in Next Steps only the steps an open opportunity pays for, and opens the Pipeline on the client", async () => {
    await withSolution(ROAD, async () => {
      expect(screen.getByRole("link", { name: "Open in Pipeline" })).toHaveAttribute("href", "/pipeline?client=c1")
      const list = screen.getByRole("heading", { level: 2, name: "Next Steps in the Pipeline" }).closest("section")!
      expect(within(list).getAllByRole("listitem").map((li) => li.textContent)).toEqual([
        "3. Front-desk guest cardOpens the guest's story.Proposal15 days",
        "4. Campaign segmentsLead15 days",
      ])
    })
  })

  it("marks the Now step Done with its outcome, which the step asks for, and the next step becomes Now", async () => {
    await withSolution(ROAD, async () => {
      fireEvent.click(screen.getByRole("button", { name: /MVP on the client's server/ }))
      const dialog = await screen.findByRole("dialog", { name: "Edit Step" })
      expect(dialog).toHaveTextContent("Step 2 of 5 on Guest 360.")
      fireEvent.click(within(dialog).getByRole("radio", { name: "Done" }))
      fireEvent.click(within(dialog).getByRole("button", { name: "Save Step" }))
      expect(await within(dialog).findByRole("alert")).toHaveTextContent("Say what came of it to mark the step Done")
      expect(writes.updateSolution).not.toHaveBeenCalled()
      type(within(dialog).getByRole("textbox", { name: "Outcome" }), "Live on their server")
      fireEvent.click(within(dialog).getByRole("button", { name: "Save Step" }))
      await waitFor(() => expect(writes.updateSolution).toHaveBeenCalledTimes(1))
      expect(wroteSteps().map((x) => x.state)).toEqual(["done", "done", "now", "later", "later"])
      await waitFor(() => expect(screen.queryByRole("dialog", { name: "Edit Step" })).not.toBeInTheDocument())
    })
  })

  it("asks for the day only on Done: today for a step being closed, and what is typed is saved", async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: new Date(2026, 10, 1) })
    await withSolution(ROAD, async () => {
      fireEvent.click(screen.getByRole("button", { name: /MVP on the client's server/ }))
      const dialog = await screen.findByRole("dialog", { name: "Edit Step" })
      expect(within(dialog).queryByLabelText("Done on")).not.toBeInTheDocument()
      fireEvent.click(within(dialog).getByRole("radio", { name: "Done" }))
      const day = within(dialog).getByLabelText("Done on")
      expect(day).toHaveValue("2026-11-01")
      expect(day).toHaveAttribute("max", "2026-11-01")
      type(within(dialog).getByRole("textbox", { name: "Outcome" }), "Live")
      type(day, "2026-10-09")
      fireEvent.click(within(dialog).getByRole("button", { name: "Save Step" }))
      await waitFor(() => expect(writes.updateSolution).toHaveBeenCalledTimes(1))
      expect(wroteSteps()[1]).toMatchObject({ state: "done", doneOn: "2026-10-09" })
    })
  })

  it("starts the day of a step already Done on the stored one", async () => {
    await withSolution(ROAD, async () => {
      fireEvent.click(screen.getByRole("button", { name: /Proof of concept/ }))
      const dialog = await screen.findByRole("dialog", { name: "Edit Step" })
      expect(within(dialog).getByLabelText("Done on")).toHaveValue(ROAD.steps[0].doneOn)
    })
  })

  it("invents no day for a Done step stored without one, and asks for it", async () => {
    const undated = { ...ROAD, steps: ROAD.steps.map((s, i) => (i === 0 ? { ...s, doneOn: null } : s)) }
    await withSolution(undated, async () => {
      fireEvent.click(screen.getByRole("button", { name: /Proof of concept/ }))
      const dialog = await screen.findByRole("dialog", { name: "Edit Step" })
      expect(within(dialog).getByLabelText("Done on")).toHaveValue("")
      fireEvent.click(within(dialog).getByRole("button", { name: "Save Step" }))
      expect(await within(dialog).findByRole("alert")).toHaveTextContent(/^Say on which day it was done$/)
      expect(writes.updateSolution).not.toHaveBeenCalled()
    })
  })

  it("adds a step at the end", async () => {
    await withSolution(ROAD, async () => {
      fireEvent.click(button("Add Step"))
      const dialog = await screen.findByRole("dialog", { name: "Add Step" })
      type(within(dialog).getByRole("textbox", { name: "Title" }), "Hand over")
      fireEvent.click(within(dialog).getByRole("button", { name: "Save Step" }))
      await waitFor(() => expect(writes.updateSolution).toHaveBeenCalledTimes(1))
      expect(wroteSteps().map((x) => x.title).at(-1)).toBe("Hand over")
      expect(wroteSteps()).toHaveLength(6)
    })
  })

  it("reorders by drag, and by Move Later and Move Earlier from the dialog", async () => {
    await withSolution(ROAD, async () => {
      const item = (title: RegExp) => screen.getByRole("button", { name: title }).closest("li")!
      const dataTransfer = { setData: vi.fn(), getData: vi.fn(), effectAllowed: "" }
      fireEvent.dragStart(item(/Campaign segments/), { dataTransfer })
      fireEvent.dragOver(item(/Front-desk guest card/), { dataTransfer })
      fireEvent.drop(item(/Front-desk guest card/), { dataTransfer })
      await waitFor(() => expect(writes.updateSolution).toHaveBeenCalledTimes(1))
      expect(wroteSteps().map((x) => x.title)).toEqual([
        "Proof of concept", "MVP on the client's server", "Campaign segments", "Front-desk guest card", "Offers assistant",
      ])

      fireEvent.click(screen.getByRole("button", { name: /Proof of concept/ }))
      const dialog = await screen.findByRole("dialog", { name: "Edit Step" })
      expect(within(dialog).getByRole("button", { name: "Move Earlier" })).toBeDisabled()
      fireEvent.click(within(dialog).getByRole("button", { name: "Move Later" }))
      await waitFor(() => expect(writes.updateSolution).toHaveBeenCalledTimes(2))
      expect(wroteSteps().map((x) => x.title).slice(0, 2)).toEqual(["MVP on the client's server", "Proof of concept"])
    })
  })

  it("deletes a step only after asking", async () => {
    await withSolution(ROAD, async () => {
      fireEvent.click(screen.getByRole("button", { name: /Offers assistant/ }))
      fireEvent.click(within(await screen.findByRole("dialog", { name: "Edit Step" })).getByRole("button", { name: "Delete Step" }))
      const ask = await screen.findByRole("alertdialog", { name: "Delete Step" })
      expect(writes.updateSolution).not.toHaveBeenCalled()
      fireEvent.click(within(ask).getByRole("button", { name: "Delete Step" }))
      await waitFor(() => expect(writes.updateSolution).toHaveBeenCalledTimes(1))
      expect(wroteSteps().map((x) => x.title)).toEqual(["Proof of concept", "MVP on the client's server", "Front-desk guest card", "Campaign segments"])
    })
  })

  it("reads State as a radio group of four that the arrow keys move through, and months as selects", async () => {
    await withSolution(ROAD, async () => {
      fireEvent.click(screen.getByRole("button", { name: /Front-desk guest card/ }))
      const dialog = await screen.findByRole("dialog", { name: "Edit Step" })
      const group = within(dialog).getByRole("radiogroup", { name: "State" })
      expect(within(group).getAllByRole("radio").map((r) => [r.textContent, r.getAttribute("aria-checked")])).toEqual([
        ["Done", "false"], ["Now", "false"], ["Next", "true"], ["Later", "false"],
      ])
      fireEvent.keyDown(within(group).getByRole("radio", { name: "Next" }), { key: "ArrowRight" })
      expect(within(group).getByRole("radio", { name: "Later" })).toHaveAttribute("aria-checked", "true")
      expect(within(dialog).getByRole("combobox", { name: "From" })).toHaveTextContent("January 2027")
      await pick(within(dialog).getByRole("combobox", { name: "From" }), "February 2027")
      await pick(within(dialog).getByRole("combobox", { name: "To (optional)" }), "April 2027")
      fireEvent.click(within(dialog).getByRole("button", { name: "Save Step" }))
      await waitFor(() => expect(writes.updateSolution).toHaveBeenCalledTimes(1))
      expect(wroteSteps()[2]).toMatchObject({ state: "later", fromMonth: "2027-02", toMonth: "2027-04" })
    })
  })

  it("keeps an outcome it was given on a step that is not Done, through a title edit", async () => {
    const steps = ROAD.steps.map((x, i) => (i === 2 ? { ...x, outcome: "Pilot findings" } : x))
    await withSolution(solution({ ...ROAD, steps }), async () => {
      fireEvent.click(screen.getByRole("button", { name: /Front-desk guest card/ }))
      const dialog = await screen.findByRole("dialog", { name: "Edit Step" })
      type(within(dialog).getByRole("textbox", { name: "Title" }), "Front-desk card")
      fireEvent.click(within(dialog).getByRole("button", { name: "Save Step" }))
      await waitFor(() => expect(writes.updateSolution).toHaveBeenCalledTimes(1))
      expect(wroteSteps()[2]).toMatchObject({ title: "Front-desk card", outcome: "Pilot findings" })
    })
  })

  it("names the contract a won opportunity became, not 'No longer listed'", async () => {
    const steps = ROAD.steps.map((x, i) => (i === 2 ? { ...x, paidBy: { type: "opportunity" as const, id: "o4" } } : x))
    await withSolution(solution({ ...ROAD, steps }), async () => {
      fireEvent.click(screen.getByRole("button", { name: /Front-desk guest card/ }))
      const dialog = await screen.findByRole("dialog", { name: "Edit Step" })
      expect(within(dialog).getByRole("combobox", { name: "Paid by (optional)" })).toHaveTextContent("Won · Contract Product graph")
    })
  })

  it("writes the road once at a time: a drop or Move Later while a save runs is ignored", async () => {
    let finish!: () => void
    writes.updateSolution.mockImplementationOnce(() => new Promise((resolve) => (finish = () => resolve({}))))
    await withSolution(ROAD, async () => {
      const item = (title: RegExp) => screen.getByRole("button", { name: title }).closest("li")!
      const dataTransfer = { setData: vi.fn(), getData: vi.fn(), effectAllowed: "" }
      fireEvent.dragStart(item(/Campaign segments/), { dataTransfer })
      fireEvent.drop(item(/Front-desk guest card/), { dataTransfer })
      await waitFor(() => expect(writes.updateSolution).toHaveBeenCalledTimes(1))
      fireEvent.dragStart(item(/Offers assistant/), { dataTransfer })
      fireEvent.drop(item(/Proof of concept/), { dataTransfer })
      expect(writes.updateSolution).toHaveBeenCalledTimes(1)
      fireEvent.click(screen.getByRole("button", { name: /Proof of concept/ }))
      const dialog = await screen.findByRole("dialog", { name: "Edit Step" })
      expect(within(dialog).getByRole("button", { name: "Move Later" })).toBeDisabled()
      finish()
      await waitFor(() => expect(within(dialog).getByRole("button", { name: "Move Later" })).toBeEnabled())
    })
  })
})

describe("the journal", () => {
  // Only Date: React Query and Radix keep their real timers. Fixed, so a year never joins the days shown.
  beforeEach(() => vi.useFakeTimers({ toFake: ["Date"], now: new Date(2026, 10, 1) }))
  afterEach(() => vi.useRealTimers())
  const entry = (o: Partial<JournalEntry>): JournalEntry => ({
    id: "j1", userId: "u1", solutionId: "s4", engagementId: null, clientId: "c1", kind: "work", date: "2026-10-27", time: null, follows: null, replaces: null, stepTitle: "MVP on the client's server",
    text: "Loading rewritten as idempotent Cypher.", decisions: [], links: [], next: null, source: null,
    createdAt: new Date(2026, 9, 27), updatedAt: new Date(2026, 9, 27), ...o,
  })
  const journalOf = () => screen.getByRole("heading", { level: 2, name: "Journal" }).closest("section")!
  const rows = () => within(journalOf()).getAllByRole("listitem").map((li) => li.textContent)

  async function withJournal(entries: JournalEntry[], body: () => Promise<void>) {
    const stored = DATA.getJournal
    DATA.getJournal = entries
    try {
      await withSolution(ROAD, body)
    } finally {
      DATA.getJournal = stored
    }
  }

  it("merges sessions, decisions, the calls of the step contracts and Done steps, newest first, and each filter keeps its kind", async () => {
    const entries = [
      entry({ id: "j1", links: ["PR #7"], next: "One nightly run.", decisions: ["Spend goes to the booking holder."], source: "Claude Code · guest-360" }),
      entry({ id: "j2", kind: "decision", date: "2026-10-22", text: "Keep the old hotels." }),
    ]
    await withJournal(entries, async () => {
      expect(rows()).toEqual([
        "27 OctWork sessionStep 2Loading rewritten as idempotent Cypher.Next: One nightly run. OpenPR #7Filed from Claude Code · guest-360EditDelete",
        "27 OctDecisionStep 2Spend goes to the booking holder.",
        "25 OctCall: Status callFrom Meetings",
        "22 OctDecisionStep 2Keep the old hotels.EditDelete",
        "20 OctCall: Status callAt RiskFrom Meetings",
        "12 SepStep 1 done: Proof of concept15 questions answered",
      ])
      const filter = (name: string) => {
        fireEvent.click(within(journalOf()).getByRole("button", { name }))
        return rows()
      }
      expect(filter("Work")).toHaveLength(1)
      expect(filter("Calls").map((r) => r!.slice(0, 18))).toEqual(["25 OctCall: Status", "20 OctCall: Status"])
      expect(filter("Decisions")).toHaveLength(2)
      expect(filter("Steps")).toEqual(["12 SepStep 1 done: Proof of concept15 questions answered"])
      expect(within(journalOf()).getByRole("button", { name: "Steps" })).toHaveAttribute("aria-pressed", "true")
    })
  })

  it("says so when a filter has nothing", async () => {
    await withJournal([], async () => {
      fireEvent.click(within(journalOf()).getByRole("button", { name: "Work" }))
      expect(screen.getByText("No work sessions yet.")).toBeInTheDocument()
    })
  })

  it("Log Work files a session on the Now step, dated today, and lists its lines", async () => {
    await withJournal([], async () => {
      fireEvent.click(button("Log Work"))
      const dialog = await screen.findByRole("dialog", { name: "Log Work" })
      expect(within(dialog).getByRole("combobox", { name: "Step" })).toHaveTextContent("2. MVP on the client's server (Now)")
      type(within(dialog).getByRole("textbox", { name: "Did" }), "Installed the stack.")
      type(within(dialog).getByRole("textbox", { name: "Decided" }), "Use the bundle.\n\nSkip the backup test.")
      type(within(dialog).getByRole("textbox", { name: "Links" }), "PR #6\nhttps://example.com/pull/6")
      type(within(dialog).getByRole("textbox", { name: "Next" }), "Test restore.")
      fireEvent.click(within(dialog).getByRole("button", { name: "Log Work" }))
      await waitFor(() => expect(writes.createJournalEntry).toHaveBeenCalledTimes(1))
      expect(writes.createJournalEntry.mock.calls[0]).toEqual([
        "u1",
        {
          solutionId: "s4", clientId: "c1", kind: "work", date: format(new Date(), "yyyy-MM-dd"), text: "Installed the stack.",
          stepTitle: "MVP on the client's server", decisions: ["Use the bundle.", "Skip the backup test."],
          links: ["PR #6", "https://example.com/pull/6"], next: "Test restore.", engagementId: "e4", time: null, follows: null,
        },
      ])
    })
  })

  it("dates a new session by the Date field, today until changed, and an edit can move the date", async () => {
    await withJournal([entry({})], async () => {
      fireEvent.click(button("Log Work"))
      const dialog = await screen.findByRole("dialog", { name: "Log Work" })
      expect(within(dialog).getByLabelText("Date")).toHaveValue("2026-11-01")
      fireEvent.change(within(dialog).getByLabelText("Date"), { target: { value: "2026-10-30" } })
      type(within(dialog).getByRole("textbox", { name: "Did" }), "Back-filled.")
      fireEvent.click(within(dialog).getByRole("button", { name: "Log Work" }))
      await waitFor(() => expect(writes.createJournalEntry).toHaveBeenCalledTimes(1))
      expect(writes.createJournalEntry.mock.calls[0]).toMatchObject(["u1", { date: "2026-10-30", text: "Back-filled." }])
    })
    await withJournal([entry({})], async () => {
      fireEvent.click(screen.getByRole("button", { name: /^Edit session of 27 Oct/ }))
      const dialog = await screen.findByRole("dialog", { name: "Edit Work Session" })
      expect(within(dialog).getByLabelText("Date")).toHaveValue("2026-10-27")
      fireEvent.change(within(dialog).getByLabelText("Date"), { target: { value: "2026-10-26" } })
      fireEvent.click(within(dialog).getByRole("button", { name: "Save Entry" }))
      await waitFor(() => expect(writes.updateJournalEntry).toHaveBeenCalledTimes(1))
      expect(writes.updateJournalEntry.mock.calls[0]).toMatchObject(["u1", "j1", { date: "2026-10-26" }])
    })
  })

  it("refuses a blank Date, naming it", async () => {
    await withJournal([], async () => {
      fireEvent.click(button("Log Work"))
      const dialog = await screen.findByRole("dialog", { name: "Log Work" })
      type(within(dialog).getByRole("textbox", { name: "Did" }), "Worked.")
      fireEvent.change(within(dialog).getByLabelText("Date"), { target: { value: "" } })
      fireEvent.click(within(dialog).getByRole("button", { name: "Log Work" }))
      expect(await within(dialog).findByRole("alert")).toHaveTextContent("Date: invalid date: use YYYY-MM-DD")
    })
  })

  it("refuses an empty Did, naming it, and writes nothing", async () => {
    await withJournal([], async () => {
      fireEvent.click(button("Log Work"))
      const dialog = await screen.findByRole("dialog", { name: "Log Work" })
      fireEvent.click(within(dialog).getByRole("button", { name: "Log Work" }))
      expect(await within(dialog).findByRole("alert")).toHaveTextContent("Did: write what happened")
      expect(writes.createJournalEntry).not.toHaveBeenCalled()
    })
  })

  it("names two sessions of one day apart for a screen reader", async () => {
    await withJournal([entry({ id: "j1", text: "First pass." }), entry({ id: "j2", text: "Second pass." })], async () => {
      const names = within(journalOf()).getAllByRole("button", { name: /^Edit session/ }).map((b) => b.getAttribute("aria-label"))
      expect(names.sort()).toEqual(["Edit session of 27 Oct: First pass.", "Edit session of 27 Oct: Second pass."])
    })
  })

  it("lists the calls of the solution's own contract when no step follows a contract", async () => {
    const stored = DATA.getSolutions
    DATA.getSolutions = [GRAPH, CHURN, SEARCH]
    try {
      await show("s1")
      fireEvent.click(within(journalOf()).getByRole("button", { name: "Calls" }))
      expect(rows().map((r) => r!.replace(/Status call.*/, "Status call"))).toEqual(["12 OctCall: Status call", "9 OctCall: Status call", "20 SepCall: Status call"])
    } finally {
      DATA.getSolutions = stored
    }
  })

  it("names the field in a dialog error, and shows two errors that read alike", async () => {
    await withJournal([], async () => {
      fireEvent.click(button("Log Work"))
      const dialog = await screen.findByRole("dialog", { name: "Log Work" })
      type(within(dialog).getByRole("textbox", { name: "Did" }), "Worked.")
      type(within(dialog).getByRole("textbox", { name: /^Decided/ }), `${"x".repeat(501)}\n${"y".repeat(501)}`)
      fireEvent.click(within(dialog).getByRole("button", { name: "Log Work" }))
      const alert = await within(dialog).findByRole("alert")
      expect(within(alert).getAllByRole("listitem").map((li) => li.textContent)).toEqual([
        "Decided: at most 500 characters",
        "Decided: at most 500 characters",
      ])
      expect(writes.createJournalEntry).not.toHaveBeenCalled()
    })
  })

  it("files a decision with its time, what it continues and replaces, offering only this solution's and this contract's entries", async () => {
    const entries = [
      entry({ id: "j1", next: "Pick the store." }),
      entry({ id: "j2", kind: "decision", date: "2026-10-22", text: "Keep the old hotels.", stepTitle: null }),
      entry({ id: "j3", solutionId: null, engagementId: "e4", date: "2026-10-23", text: "On the contract." }),
      entry({ id: "j4", solutionId: "s1", text: "Another solution." }),
    ]
    await withJournal(entries, async () => {
      fireEvent.click(button("Log Work"))
      const dialog = await screen.findByRole("dialog", { name: "Log Work" })
      await pick(within(dialog).getByRole("combobox", { name: "Type" }), "Decision")
      expect(within(dialog).queryByRole("textbox", { name: "Decided" })).not.toBeInTheDocument()
      fireEvent.keyDown(within(dialog).getByRole("combobox", { name: "Continues" }), { key: "Enter" })
      expect((await screen.findAllByRole("option")).map((o) => o.textContent)).toEqual([
        "Nothing", "27 Oct: Loading rewritten as idempotent Cypher.", "23 Oct: On the contract.", "22 Oct: Keep the old hotels.",
      ])
      fireEvent.keyDown(screen.getByRole("option", { name: "27 Oct: Loading rewritten as idempotent Cypher." }), { key: "Enter" })
      await pick(within(dialog).getByRole("combobox", { name: "Replaces" }), "22 Oct: Keep the old hotels.")
      fireEvent.change(within(dialog).getByLabelText("Time"), { target: { value: "15:30" } })
      type(within(dialog).getByRole("textbox", { name: "Decision" }), "Drop the old hotels.")
      fireEvent.click(within(dialog).getByRole("button", { name: "Log Work" }))
      await waitFor(() => expect(writes.createJournalEntry).toHaveBeenCalledTimes(1))
      expect(writes.createJournalEntry.mock.calls[0]).toMatchObject([
        "u1",
        { solutionId: "s4", engagementId: "e4", kind: "decision", time: "15:30", follows: "j1", replaces: "j2", text: "Drop the old hotels." },
      ])
    })
  })

  it("offers under Continues and Replaces what the picked contract allows, and files it on that contract", async () => {
    const entries = [
      entry({ id: "j1", solutionId: null, engagementId: "e4", text: "On the MVP contract." }),
      entry({ id: "j2", solutionId: null, engagementId: "e2", kind: "decision", date: "2026-10-22", text: "Old pick.", stepTitle: null }),
      entry({ id: "j3", solutionId: null, engagementId: "e2", kind: "decision", date: "2026-10-23", time: "09:00", createdAt: new Date(2026, 9, 27, 2), text: "New pick.", stepTitle: null, replaces: "j2" }),
      entry({ id: "j4", solutionId: null, engagementId: "e2", date: "2026-10-23", time: "18:00", createdAt: new Date(2026, 9, 27, 1), text: "Pilot session." }),
    ]
    await withJournal(entries, async () => {
      fireEvent.click(button("Log Work"))
      const dialog = await screen.findByRole("dialog", { name: "Log Work" })
      await pick(within(dialog).getByRole("combobox", { name: "Type" }), "Decision")
      const offered = async (name: string) => {
        fireEvent.keyDown(within(dialog).getByRole("combobox", { name }), { key: "Enter" })
        const options = (await screen.findAllByRole("option")).map((o) => o.textContent)
        fireEvent.keyDown(screen.getByRole("option", { name: "Nothing" }), { key: "Enter" })
        return options
      }
      expect(await offered("Continues")).toEqual(["Nothing", "27 Oct: On the MVP contract."])
      await pick(within(dialog).getByRole("combobox", { name: "Contract" }), "Search pilot")
      expect(await offered("Continues")).toEqual(["Nothing", "23 Oct: Pilot session.", "23 Oct: New pick.", "22 Oct: Old pick."])
      expect(await offered("Replaces")).toEqual(["Nothing", "23 Oct: New pick."])
      type(within(dialog).getByRole("textbox", { name: "Decision" }), "Ship it.")
      fireEvent.click(within(dialog).getByRole("button", { name: "Log Work" }))
      await waitFor(() => expect(writes.createJournalEntry).toHaveBeenCalledTimes(1))
      expect(writes.createJournalEntry.mock.calls[0]).toMatchObject(["u1", { engagementId: "e2" }])
    })
  })

  const filed = [
    entry({ id: "j1", text: "First." }),
    entry({ id: "j2", kind: "decision", date: "2026-10-22", text: "Old pick.", stepTitle: null }),
    entry({ id: "j3", kind: "decision", engagementId: "e2", date: "2026-10-28", time: "08:15", text: "New pick.", stepTitle: null, follows: "j1", replaces: "j2" }),
  ]
  const editNewPick = async () => {
    fireEvent.click(screen.getByRole("button", { name: /^Edit decision of 28 Oct/ }))
    return screen.findByRole("dialog", { name: "Edit Decision" })
  }

  it("saves an untouched entry with the time, contract and pointers it had", async () => {
    await withJournal(filed, async () => {
      const dialog = await editNewPick()
      fireEvent.click(within(dialog).getByRole("button", { name: "Save Entry" }))
      await waitFor(() => expect(writes.updateJournalEntry).toHaveBeenCalledTimes(1))
      expect(writes.updateJournalEntry.mock.calls[0]).toMatchObject(["u1", "j3", { time: "08:15", engagementId: "e2", follows: "j1", replaces: "j2" }])
    })
  })

  it("drops a Continues the new contract no longer shares with the entry", async () => {
    const entries = [
      entry({ id: "far", solutionId: "s1", engagementId: "e4", text: "Elsewhere." }),
      entry({ id: "j2", engagementId: "e4", text: "Followed it.", follows: "far" }),
    ]
    await withJournal(entries, async () => {
      fireEvent.click(screen.getByRole("button", { name: /^Edit session of 27 Oct: Followed it/ }))
      const dialog = await screen.findByRole("dialog", { name: "Edit Work Session" })
      await pick(within(dialog).getByRole("combobox", { name: "Contract" }), "No contract")
      fireEvent.click(within(dialog).getByRole("button", { name: "Save Entry" }))
      await waitFor(() => expect(writes.updateJournalEntry).toHaveBeenCalledTimes(1))
      expect(writes.updateJournalEntry.mock.calls[0]).toMatchObject(["u1", "j2", { engagementId: null, follows: null }])
    })
  })

  it("does not offer a decision its own replacement", async () => {
    await withJournal(filed, async () => {
      fireEvent.click(screen.getByRole("button", { name: /^Edit decision of 22 Oct/ }))
      const dialog = await screen.findByRole("dialog", { name: "Edit Decision" })
      fireEvent.keyDown(within(dialog).getByRole("combobox", { name: "Replaces" }), { key: "Enter" })
      expect((await screen.findAllByRole("option")).map((o) => o.textContent)).toEqual(["Nothing"])
    })
  })

  it("says so and saves nothing when the time is half typed", async () => {
    await withJournal([], async () => {
      fireEvent.click(button("Log Work"))
      const dialog = await screen.findByRole("dialog", { name: "Log Work" })
      type(within(dialog).getByRole("textbox", { name: "Did" }), "Worked.")
      // What a browser reports for "10:--": an empty value and badInput.
      Object.defineProperty(within(dialog).getByLabelText("Time"), "validity", { value: { badInput: true } })
      fireEvent.click(within(dialog).getByRole("button", { name: "Log Work" }))
      expect(await within(dialog).findByRole("alert")).toHaveTextContent("Time: invalid time: use HH:MM")
      expect(writes.createJournalEntry).not.toHaveBeenCalled()
    })
  })

  it("says what an entry continues, whether its next step still waits, and what was replaced", async () => {
    const entries = [
      entry({ id: "j1", next: "Pick the store." }),
      entry({ id: "j2", kind: "event", date: "2026-10-28", time: "09:00", text: "Store picked.", follows: "j1", next: "Load it." }),
      entry({ id: "j3", kind: "decision", date: "2026-10-22", text: "Keep the old hotels.", stepTitle: null }),
      entry({ id: "j4", kind: "decision", date: "2026-10-23", text: "Drop them.", stepTitle: null, replaces: "j3" }),
    ]
    await withJournal(entries, async () => {
      const row = (text: string) => within(journalOf()).getAllByRole("listitem").find((li) => li.textContent!.includes(text))!
      expect(row("Store picked.")).toHaveTextContent("Event09:00")
      expect(row("Store picked.")).toHaveTextContent("Continues 27 Oct: Loading rewritten as idempotent Cypher.")
      expect(row("Store picked.")).toHaveTextContent("Next: Load it. Open")
      expect(row("Next: Pick the store.")).toHaveTextContent("Next: Pick the store. Picked up")
      expect(row("Replaced by")).toHaveTextContent("DecisionReplacedReplaced by 23 Oct: Drop them.")
      expect(row("Replaces 22 Oct")).toHaveTextContent("Replaces 22 Oct: Keep the old hotels.")
      fireEvent.click(within(journalOf()).getByRole("button", { name: "Events" }))
      expect(rows()).toHaveLength(1)
    })
  })

  it("edits and deletes an entry; a decision taken in a session has no buttons of its own", async () => {
    await withJournal([entry({ decisions: ["Spend goes to the booking holder."] })], async () => {
      fireEvent.click(screen.getByRole("button", { name: "Edit session of 27 Oct: Loading rewritten as idempotent Cypher." }))
      const dialog = await screen.findByRole("dialog", { name: "Edit Work Session" })
      type(within(dialog).getByRole("textbox", { name: "Did" }), "Edited.")
      fireEvent.click(within(dialog).getByRole("button", { name: "Save Entry" }))
      await waitFor(() => expect(writes.updateJournalEntry).toHaveBeenCalledTimes(1))
      expect(writes.updateJournalEntry.mock.calls[0]).toMatchObject(["u1", "j1", { text: "Edited.", decisions: ["Spend goes to the booking holder."] }])
      expect(screen.queryByRole("button", { name: /decision of/ })).not.toBeInTheDocument()

      fireEvent.click(screen.getByRole("button", { name: "Delete session of 27 Oct: Loading rewritten as idempotent Cypher." }))
      fireEvent.click(await screen.findByRole("button", { name: "Delete Work Session" }))
      await waitFor(() => expect(writes.deleteJournalEntry.mock.calls[0]).toEqual(["u1", "j1"]))
    })
  })
})

describe("what is late and what comes next", () => {
  afterEach(() => vi.useRealTimers())
  const on = (month: number, day: number) => vi.useFakeTimers({ toFake: ["Date"], now: new Date(2026, month - 1, day) })
  const section = (name: string) => screen.getByRole("heading", { level: 2, name }).closest("section")!
  const nowCard = () => section("MVP on the client's server")
  const nowStepCard = () => within(section("Roadmap")).getByRole("button", { current: "step" })
  const entry = (id: string, date: string, next: string | null, over: Partial<JournalEntry> = {}): JournalEntry => ({
    id, userId: "u1", clientId: "c1", solutionId: "s4", engagementId: null, kind: "work", date, time: null, follows: null, replaces: null,
    stepTitle: null, text: `Worked on ${id}`, decisions: [], links: [], next, source: null, createdAt: new Date(2026, 10, 1), updatedAt: new Date(2026, 10, 1), ...over,
  })
  const withJournal = async (entries: JournalEntry[], body: () => Promise<void>) => {
    const stored = DATA.getJournal
    DATA.getJournal = entries
    try {
      await withSolution(ROAD, body)
    } finally {
      DATA.getJournal = stored
    }
  }
  const paidByOpportunity = solution({ ...ROAD, steps: ROAD.steps.map((x, i) => (i === 1 ? { ...x, paidBy: { type: "opportunity" as const, id: "o1" } } : x)) })

  it("keeps the solution's contract's days and tasks when no contract pays the Now step, and says whose they are", async () => {
    on(11, 1)
    await withSolution(paidByOpportunity, async () => {
      const card = nowCard()
      expect(within(card).getByText("No contract yet: days and tasks follow once the opportunity is won.")).toBeInTheDocument()
      expect(within(card).getByRole("link", { name: "Guest MVP" }).parentElement).toHaveTextContent("The solution's contract · Guest MVP · active · last call 25 Oct 2026")
      expect(within(card).getByText("6.5 of 11 days used")).toBeInTheDocument()
      // Whose days they are comes first for a screen reader too.
      expect(card.textContent).toMatch(/The solution's contract.*6\.5 of 11 days used/)
      expect(within(card).getAllByRole("listitem").map((li) => li.textContent)).toEqual(["Back up and restore12 Nov", "Handover session20 Nov"])
      // The road does not give the step days that are not its own.
      expect(nowStepCard()).not.toHaveTextContent("days used")
    })
  })

  it.each([
    ["contract", "Contract · not found"],
    ["opportunity", "Opportunity · not found"],
  ] as const)("says the step's %s is not found when it was deleted, never that there is no contract yet", async (type, said) => {
    on(11, 1)
    const gone = solution({ ...ROAD, steps: ROAD.steps.map((x, i) => (i === 1 ? { ...x, paidBy: { type, id: "gone" } } : x)) })
    await withSolution(gone, async () => {
      expect(within(nowCard()).getByText(said)).toBeInTheDocument()
      expect(nowCard()).not.toHaveTextContent("No contract yet")
      expect(within(nowCard()).getByText("6.5 of 11 days used")).toBeInTheDocument()
    })
  })

  it.each([
    { day: [11, 30], late: false, overdue: ["Back up and restoreOverdue12 Nov", "Handover sessionOverdue20 Nov"] },
    { day: [11, 12], late: false, overdue: ["Back up and restore12 Nov", "Handover session20 Nov"] },
    { day: [12, 1], late: true, overdue: ["Back up and restoreOverdue12 Nov", "Handover sessionOverdue20 Nov"] },
  ])("says Overdue on a task past its day, and Late on a Now step only after its last month: $day", async ({ day: [m, d], late, overdue }) => {
    on(m, d)
    await withSolution(ROAD, async () => {
      expect(within(nowCard()).getAllByRole("listitem").map((li) => li.textContent)).toEqual(overdue)
      expect(within(nowCard()).queryAllByText("Late")).toHaveLength(late ? 1 : 0)
      // One on the whole road, and it is the Now step's.
      expect(within(section("Roadmap")).queryAllByText("Late")).toHaveLength(late ? 1 : 0)
      expect(within(nowStepCard()).queryAllByText("Late")).toHaveLength(late ? 1 : 0)
    })
  })

  it("shows the next step the newest open thread left, with its date and wait, until something picks it up", async () => {
    on(11, 11)
    const open = [entry("a", "2026-11-01", "Ask for the store list"), entry("b", "2026-11-08", "Load the store list"), entry("c", "2026-11-10", null), entry("f", "2026-11-20", "Dated ahead"), entry("g", "2026-11-11", "Another client's step", { solutionId: "s1", clientId: "c2" })]
    await withJournal(open, async () => {
      const card = nowCard()
      expect(within(card).getByText("Left open in the journal").parentElement).toHaveTextContent("Left open in the journalLoad the store list8 Nov · waiting 3 days")
      expect(card).not.toHaveTextContent("Ask for the store list")
    })
    cleanup()
    // Picked up from an entry on no solution: the older thread is now the newest open one.
    await withJournal([...open, entry("d", "2026-11-11", null, { follows: "b", solutionId: null, engagementId: "e4" })], async () => {
      expect(within(nowCard()).getByText("Left open in the journal").parentElement).toHaveTextContent("Ask for the store list1 Nov · waiting 10 days")
      expect(nowCard()).not.toHaveTextContent("Load the store list")
    })
    cleanup()
    await withJournal([...open.slice(1, 2), entry("e", "2026-11-11", null, { follows: "b" })], async () => {
      expect(screen.queryByText("Left open in the journal")).not.toBeInTheDocument()
    })
  })

  it("shows none of it while presenting", async () => {
    on(12, 1)
    nav.search = "?present=1"
    await withJournal([entry("a", "2026-11-01", "Ask for the store list")], async () => {
      for (const words of ["Late", "Overdue", "Left open in the journal", "6.5 of 11 days used"]) expect(screen.queryByText(words)).not.toBeInTheDocument()
    })
    cleanup()
    await withSolution(paidByOpportunity, async () => {
      expect(nowCard()).not.toHaveTextContent("The solution's contract")
      expect(nowCard()).not.toHaveTextContent("No contract yet")
      expect(within(nowCard()).queryByRole("listitem")).not.toBeInTheDocument()
    })
  })
})

describe("Present", () => {
  /** A contract without a name reads as its rate: the money Present must hide. */
  const priced = ROAD
  const withRate = async (body: () => Promise<void>) => {
    const journal = DATA.getJournal
    // Most entries are on the solution's contract: its line must not say the rate either.
    DATA.getJournal = [
      { id: "p1", userId: "u1", clientId: "c1", solutionId: "s4", engagementId: "e4", kind: "work", date: "2026-10-27", time: null, follows: null, replaces: null, stepTitle: null, text: "Loaded.", decisions: [], links: [], next: null, source: null, createdAt: new Date(), updatedAt: new Date() },
    ]
    const stored = DATA.getEngagements
    DATA.getEngagements = (stored as { id: string }[]).map((e) => (e.id === "e4" ? { ...e, name: null } : e))
    try {
      await withSolution(priced, body)
    } finally {
      DATA.getEngagements = stored
      DATA.getJournal = journal
    }
  }

  it("offers Present, which writes ?present=1", async () => {
    await withRate(async () => {
      expect(document.body.textContent).toContain("€600")
      fireEvent.click(button("Present"))
      expect(window.location.search).toBe("?present=1")
    })
  })

  it("holds no € amount and no way to edit, keeps the way back presenting, and Stop Presenting drops it", async () => {
    nav.search = "?present=1"
    window.history.replaceState(null, "", "/solutions/s4?present=1")
    await withRate(async () => {
      expect(document.body.textContent).not.toContain("€")
      for (const name of [/^Log Work/, /^Edit/, /^Add/, /^Write/, /^More actions/, /^Delete/]) {
        expect(screen.queryByRole("button", { name })).not.toBeInTheDocument()
      }
      expect(screen.getByText(/^Presenting:/)).toBeInTheDocument()
      expect(screen.getByRole("link", { name: "Back to Solutions" })).toHaveAttribute("href", "/solutions?present=1")
      // The road shows, but its steps open nothing.
      expect(screen.getByRole("heading", { level: 2, name: "Roadmap" })).toBeInTheDocument()
      fireEvent.click(button("Stop Presenting"))
      expect(window.location.pathname + window.location.search).toBe("/solutions/s4")
    })
  })

  it("shows no days: no usage, no bar, no estimate, on the road, the Now card or the pipeline", async () => {
    nav.search = "?present=1"
    await withRate(async () => {
      expect(document.body.textContent).not.toMatch(/days? used|hours? used|\d+ days?\b/)
      expect(screen.queryByRole("progressbar")).not.toBeInTheDocument()
      // What pays stays: the pipeline still names its opportunities.
      expect(screen.getByRole("heading", { level: 2, name: "Next Steps in the Pipeline" })).toBeInTheDocument()
    })
  })

  it("keeps the step cards from opening anything", async () => {
    nav.search = "?present=1"
    await withRate(async () => {
      const road = screen.getByRole("heading", { level: 2, name: "Roadmap" }).closest("section")!
      const cards = within(road).getAllByRole("button")
      expect(cards).toHaveLength(ROAD.steps.length)
      for (const card of cards) expect(card).toBeDisabled()
      fireEvent.click(cards[0])
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument()
    })
  })

  it("lists in Sections only what it shows, so no link points at nothing", async () => {
    nav.search = "?present=1"
    await withRate(async () => {
      const anchors = Array.from(document.querySelectorAll<HTMLAnchorElement>('a[href^="#"]'))
      for (const a of anchors) expect(document.getElementById(a.getAttribute("href")!.slice(1)), a.getAttribute("href")!).not.toBeNull()
    })
  })

  it("hides the owner's notes: the journal, its calls, the old Steps and History, and what pays for the Now step", async () => {
    const stored = { journal: DATA.getJournal, meetings: DATA.getMeetings }
    DATA.getJournal = [
      { id: "n1", userId: "u1", clientId: "c1", solutionId: "s4", engagementId: "e4", kind: "decision", date: "2026-10-27", time: null, follows: null, replaces: null, stepTitle: null, text: "Never below the floor price.", decisions: [], links: [], next: "Send the new offer", source: null, createdAt: new Date(), updatedAt: new Date() },
    ]
    DATA.getMeetings = [...(stored.meetings as Meeting[]), { ...(stored.meetings as Meeting[])[0], id: "m9", engagementId: "e4", date: "2026-10-26", text: "They asked for a discount" }]
    const own = {
      ...ROAD,
      steps: ROAD.steps.map((s) => (s.state === "now" ? { ...s, paidBy: null } : s)),
      sections: { ...ROAD.sections, purpose: "One guest record", steps: "Twelve weeks at most", history: "2026-09-14 Quote sent with a margin" },
    }
    const notes = ["Never below the floor price.", "Send the new offer", "They asked for a discount", "Twelve weeks at most", "Quote sent with a margin", "Nothing pays for this step yet."]
    const sections = () => Array.from(document.querySelectorAll('a[href^="#"]'), (a) => a.getAttribute("href"))
    try {
      await withSolution(own, async () => {
        for (const note of notes) expect(document.body.textContent, note).toContain(note)
        expect(sections()).toEqual(expect.arrayContaining(["#purpose", "#steps", "#history"]))
      })
      cleanup()
      nav.search = "?present=1"
      await withSolution(own, async () => {
        for (const note of notes) expect(document.body.textContent, note).not.toContain(note)
        expect(screen.queryByRole("heading", { name: "Journal" })).not.toBeInTheDocument()
        expect(sections()).toContain("#purpose")
        expect(sections()).not.toContain("#steps")
        expect(sections()).not.toContain("#history")
        // What is written for the client stays, and so do the road and the Now step.
        expect(screen.getByText("One guest record")).toBeInTheDocument()
        expect(screen.getByRole("heading", { level: 2, name: "MVP on the client's server" })).toBeInTheDocument()
        expect(screen.getByText("Presenting: the journal, days, money and edit controls are hidden.")).toBeInTheDocument()
      })
    } finally {
      DATA.getJournal = stored.journal
      DATA.getMeetings = stored.meetings
    }
  })

  it.each(["contract", "opportunity"] as const)("says nothing of a paying %s that is gone, on the road or the Now card", async (type) => {
    const gone = { ...ROAD, steps: ROAD.steps.map((s) => (s.state === "now" ? { ...s, paidBy: { type, id: "deleted" } } : s)) }
    await withSolution(gone, async () => expect(screen.getAllByText(/^(Contract|Opportunity) · not found$/)).toHaveLength(2))
    cleanup()
    nav.search = "?present=1"
    await withSolution(gone, async () => {
      expect(document.body.textContent).not.toContain("not found")
      // A payer that is there still reads on its step.
      expect(screen.getByText("Contract · closed")).toBeInTheDocument()
    })
  })

  it("reached with an editor open (Back), shows the saved text and gives the draft back after", async () => {
    const client = new QueryClient()
    const page = () => (
      <QueryClientProvider client={client}>
        <SolutionPage id="s1" />
      </QueryClientProvider>
    )
    const { rerender } = render(page())
    fireEvent.click(await screen.findByRole("button", { name: "Edit Requirements" }))
    const field = () => screen.getByRole("textbox", { name: "Requirements" })
    type(field(), "Our floor price")
    nav.search = "?present=1"
    rerender(page())
    expect(screen.queryByRole("textbox")).not.toBeInTheDocument()
    expect(screen.queryByRole("button", { name: /^(Save|Cancel)/ })).not.toBeInTheDocument()
    expect(screen.queryByText("Unsaved changes")).not.toBeInTheDocument()
    expect(screen.getByText("Nightly load from the ERP")).toBeInTheDocument()
    nav.search = ""
    rerender(page())
    expect(field()).toHaveValue("Our floor price")
  })

  it("cannot be turned on over an open editor or unsaved model edits", async () => {
    await show()
    expect(button("Present")).toBeEnabled()
    fireEvent.click(button("Edit Requirements"))
    expect(button("Present")).toBeDisabled()
    expect(button("Present")).toHaveAccessibleDescription("Save or cancel your edits first.")
    fireEvent.click(button("Cancel"))
    expect(button("Present")).toBeEnabled()
    fireEvent.mouseDown(screen.getByRole("tab", { name: "Entities" }))
    fireEvent.click(button("Add Entity"))
    expect(button("Present")).toBeDisabled()
  })

  it("says plainly what is missing, without pointing at controls it hides", async () => {
    nav.search = "?present=1"
    await withSolution(solution({ ...ROAD, target: null }), async () => {
      expect(screen.getByText("No target set")).toBeInTheDocument()
      expect(document.body.textContent).not.toMatch(/Edit Details|Log Work/)
    })
  })

  it("says so too when there are no steps", async () => {
    nav.search = "?present=1"
    await withSolution(solution({ ...ROAD, id: "s7", engagementId: null, steps: [] }), async () => {
      expect(screen.getByText("No steps yet")).toBeInTheDocument()
      expect(document.body.textContent).not.toContain("Add the steps")
    })
  })
})

it("says the solution's name for the tab's title", async () => {
  const title = renderHook(() => useCurrentRecordTitle())
  await show()
  expect(title.result.current).toBe(screen.getByRole("heading", { level: 1 }).textContent)
})

it("goes back to the list as it was filtered", async () => {
  // The list, left filtered.
  Object.assign(nav, { path: "/solutions", search: "status=building" })
  renderHook(() => useViewParams()).unmount()
  Object.assign(nav, { path: "/solutions/s4", search: "" })
  await show()
  expect(screen.getByRole("link", { name: "Back to Solutions" })).toHaveAttribute("href", "/solutions?status=building")
})

it.each([
  // Left presenting, then stopped on the solution's page.
  ["status=building&present=1", "", "/solutions?status=building"],
  // Presenting on the solution's page, the list left filtered.
  ["status=building", "?present=1", "/solutions?status=building&present=1"],
])("goes back from a list left at %s, the page at '%s', to %s, Discard Changes too", async (list, page, back) => {
  Object.assign(nav, { path: "/solutions", search: list })
  renderHook(() => useViewParams()).unmount()
  Object.assign(nav, { path: "/solutions/s4", search: page })
  await show()
  expect(screen.getByRole("link", { name: "Back to Solutions" })).toHaveAttribute("href", back)
  if (page) return
  fireEvent.click(button("Add Entity"))
  fireEvent.click(screen.getByRole("link", { name: "Back to Solutions" }))
  const ask = await screen.findByRole("alertdialog", { name: "Discard Changes" })
  fireEvent.click(within(ask).getByRole("button", { name: "Discard Changes" }))
  expect(push).toHaveBeenCalledWith(back)
})

describe("the names on a solution", () => {
  const card = () => screen.getByRole("heading", { level: 2, name: "MVP on the client's server" }).closest("section")!
  it("open the client, the contract, a task, the calls and a new task on its contract", async () => {
    await withSolution(ROAD, async () => {
      expect(screen.getAllByRole("link", { name: "Nordwind Retail S.p.A." })[0]).toHaveAttribute("href", "/clients/c1")
      const contract = within(card()).getByRole("link", { name: "Guest MVP" })
      expect(contract.getAttribute("href")).toMatch(/^\/contracts\//)
      const id = contract.getAttribute("href")!.split("/")[2]
      expect(within(card()).getByRole("link", { name: "Open in Tasks" })).toHaveAttribute("href", `/tasks?client=c1&contract=${id}`)
      expect(screen.getAllByRole("link", { name: "From Meetings" })[0]).toHaveAttribute("href", "/clients/c1#meetings")
      fireEvent.click(within(card()).getByRole("button", { name: "Back up and restore" }))
      const task = await screen.findByRole("dialog", { name: "Back up and restore" })
      fireEvent.click(within(task).getByRole("button", { name: "Cancel" }))
      await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull())
      fireEvent.click(button("Add Task"))
      const form = await screen.findByRole("dialog", { name: "New Task" })
      expect(within(form).getByRole("combobox", { name: /^Contract/ })).toHaveTextContent("Guest MVP")
    })
  })

  it("stay plain text when presenting, with no Add Task", async () => {
    nav.search = "?present=1"
    await withSolution(ROAD, async () => {
      for (const a of screen.queryAllByRole("link")) expect(a.getAttribute("href")).not.toMatch(/^\/(clients|contracts)\//)
      expect(screen.queryByRole("button", { name: "Add Task" })).toBeNull()
      expect(within(card()).queryByRole("button", { name: "Back up and restore" })).toBeNull()
    })
  })
})

it("files Add Task on the step's contract, not the solution's", async () => {
  await withSolution({ ...ROAD, engagementId: "e1" }, async () => {
    fireEvent.click(button("Add Task"))
    const form = await screen.findByRole("dialog", { name: "New Task" })
    type(within(form).getByLabelText("Title"), "Tune the load")
    fireEvent.click(within(form).getByRole("button", { name: "Add Task" }))
    await waitFor(() => expect(writes.createTask).toHaveBeenCalledWith("u1", expect.objectContaining({ title: "Tune the load", engagementId: "e4" })))
  })
})

describe("a name's link with unsaved section text", () => {
  const clientLink = () => screen.getAllByRole("link", { name: "Nordwind Retail S.p.A." })[0]
  const contractLinks = () => screen.getAllByRole("link", { name: "Guest MVP" })
  const meetings = () => screen.getAllByRole("link", { name: "From Meetings" })[0]

  it.each([
    ["the client", clientLink],
    ["the contract in the header", () => contractLinks()[0]],
    ["the contract on the Now card", () => contractLinks().at(-1)!],
    ["From Meetings", meetings],
  ])("asks before %s discards it", async (_name, link) => {
    await withSolution(ROAD, async () => {
      fireEvent.click(button("Add Entity"))
      expect(fireEvent.click(link())).toBe(false)
      expect(await screen.findByRole("alertdialog", { name: "Discard Changes" })).toBeInTheDocument()
    })
  })

  it("asks once for a link in a task's dialog, and not at all once nothing is unsaved", async () => {
    await withSolution(ROAD, async () => {
      expect(screen.queryByRole("alertdialog")).toBeNull()
      fireEvent.click(button("Add Entity"))
      fireEvent.click(screen.getByRole("button", { name: "Back up and restore" }))
      const task = await screen.findByRole("dialog", { name: "Back up and restore" })
      fireEvent.click(within(task).getByRole("link", { name: "Nordwind Retail S.p.A." }))
      const ask = await screen.findByRole("alertdialog", { name: "Discard Changes" })
      fireEvent.click(within(ask).getByRole("button", { name: "Discard Changes" }))
      await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull())
      await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull())
    })
  })
})

it("names a journal entry's contract as a link", async () => {
  const stored = DATA.getJournal
  DATA.getJournal = [
    { id: "p1", userId: "u1", clientId: "c1", solutionId: "s4", engagementId: "e4", kind: "work", date: "2026-10-27", time: null, follows: null, replaces: null, stepTitle: null, text: "Loaded.", decisions: [], links: [], next: null, source: null, createdAt: new Date(), updatedAt: new Date() },
  ]
  try {
    await withSolution(ROAD, async () => {
      const journal = screen.getByRole("heading", { level: 2, name: "Journal" }).closest("section")!
      expect(within(journal).getByRole("link", { name: "Guest MVP" })).toHaveAttribute("href", "/contracts/e4")
    })
  } finally {
    DATA.getJournal = stored
  }
})
