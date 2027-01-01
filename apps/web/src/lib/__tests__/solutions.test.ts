import { describe, expect, it } from "vitest"

import { contractUsage } from "@/lib/engagements"
import {
  followStep,
  completeStep,
  contractState,
  filledSections,
  filterSolutions,
  historyEntries,
  lastActivity,
  lineLabel,
  missingSections,
  moveStep,
  nowStep,
  pipelineSteps,
  roadRow,
  saveStep,
  sectionsFor,
  stepContract,
  stepUsage,
  usageSummary,
  stepWhen,
  solutionContractIds,
  solutionFilters,
  solutionNameTaken,
  usedStack,
} from "@/lib/solutions"
import { SOLUTION_KIND_SECTIONS, SOLUTION_SECTIONS, normalizeSolutionSections, normalizeSolutionSteps } from "@/types/schemas"

import type { JournalEntry, Meeting, Solution, SolutionKind, SolutionStep } from "@/types"

/** Made-up data: Nordwind Retail S.p.A.'s product knowledge graph and a second, older solution. */
const solution = (o: Partial<Solution> & Pick<Solution, "id">): Solution => ({
  userId: "u1", clientId: "c1", engagementId: null, name: o.id, status: "proposed", kind: "product", target: null, steps: [], domain: null, stack: [],
  sections: normalizeSolutionSections({}), entities: [], relations: [],
  createdAt: new Date(2026, 0, 1), updatedAt: new Date(2026, 0, 1), ...o,
})
const GRAPH = solution({
  id: "graph", name: "Product knowledge graph", status: "delivered", stack: ["neo4j", "gds", "kafka"],
  updatedAt: new Date(2026, 9, 1),
})
const SEARCH = solution({ id: "search", clientId: "c2", stack: ["kafka"], updatedAt: new Date(2026, 9, 5) })
const OLD = solution({ id: "old", status: "retired", stack: ["neo4j"], updatedAt: new Date(2025, 5, 1) })
const ALL = [GRAPH, OLD, SEARCH]
const none = { client: null, status: null, kind: null, stack: null, q: null }
const ids = (list: Solution[]) => list.map((s) => s.id)

describe("filterSolutions", () => {
  it("keeps one kind", () => {
    const mixed = [solution({ id: "p", kind: "product" }), solution({ id: "a", kind: "advisory" })]
    expect(ids(filterSolutions(mixed, { ...none, kind: "advisory" }))).toEqual(["a"])
  })

  it("lists every solution, the most recently updated first", () => {
    expect(ids(filterSolutions(ALL, none))).toEqual(["search", "graph", "old"])
  })

  it("narrows by client, status and stack, and by all three at once", () => {
    expect(ids(filterSolutions(ALL, { ...none, client: "c1" }))).toEqual(["graph", "old"])
    expect(ids(filterSolutions(ALL, { ...none, status: "retired" }))).toEqual(["old"])
    expect(ids(filterSolutions(ALL, { ...none, stack: "kafka" }))).toEqual(["search", "graph"])
    expect(ids(filterSolutions(ALL, { ...none, client: "c1", status: "delivered", stack: "neo4j" }))).toEqual(["graph"])
    expect(filterSolutions(ALL, { ...none, client: "c2", stack: "neo4j" })).toEqual([])
  })

  it("searches the name, domain, stack and every section's text, in any case", () => {
    const written = solution({
      id: "written", domain: "Retail",
      sections: normalizeSolutionSections({ kpis: "Search time from 4 s to 1 s", history: "2026-06-30 Threshold to 0.85" }),
    })
    const list = [...ALL, written]
    expect(ids(filterSolutions(list, { ...none, q: "knowledge" }))).toEqual(["graph"])
    expect(ids(filterSolutions(list, { ...none, q: "SEARCH TIME" }))).toEqual(["written"])
    expect(ids(filterSolutions(list, { ...none, q: "threshold" }))).toEqual(["written"])
    expect(ids(filterSolutions(list, { ...none, q: "retail" }))).toEqual(["written"])
    expect(ids(filterSolutions(list, { ...none, q: "GDS" }))).toEqual(["graph"])
    expect(ids(filterSolutions([...list, solution({ id: "t", target: "One guest record on screen" })], { ...none, q: "GUEST RECORD" }))).toEqual(["t"])
    expect(ids(filterSolutions(list, { ...none, q: "kafka", client: "c1" }))).toEqual(["graph"])
    expect(filterSolutions(list, { ...none, q: "salesforce" })).toEqual([])
  })
})

describe("solutionFilters", () => {
  it("reads the five params, a tag in lowercase and the search trimmed", () => {
    expect(solutionFilters(new URLSearchParams("client=c1&status=building&kind=advisory&stack=Neo4j&q=+Graph+"))).toEqual({
      client: "c1", status: "building", kind: "advisory", stack: "neo4j", q: "Graph",
    })
  })

  it("reads a missing, empty or unknown value as no filter", () => {
    expect(solutionFilters(new URLSearchParams("client=&status=done&kind=gadget&q=%20"))).toEqual(none)
  })
})

describe("usedStack", () => {
  it("lists each technology once, alphabetically", () => {
    expect(usedStack(ALL)).toEqual(["gds", "kafka", "neo4j"])
  })
})

describe("filledSections", () => {
  it("counts the sections with text, a blank one as empty", () => {
    expect(filledSections(GRAPH)).toBe(0)
    const sections = normalizeSolutionSections({ purpose: "One graph for the catalog", kpis: "  \n", results: "Search time halved" })
    expect(filledSections({ sections })).toBe(2)
  })
})

describe("missingSections", () => {
  it("lists the sections with no text in their order, a blank one included", () => {
    const sections = normalizeSolutionSections({ purpose: "One graph for the catalog", kpis: "  \n", results: "Search time halved" })
    expect(missingSections({ sections })).toEqual(["requirements", "kpis", "sources", "model", "architecture", "steps", "history"])
    // A solution carries its kind, and a product no longer asks for Steps and History.
    expect(missingSections(GRAPH)).toHaveLength(7)
  })
})

describe("contractState", () => {
  it("is Pre-sales without a contract, else the contract's own state", () => {
    expect(contractState(undefined)).toBe("Pre-sales")
    expect(contractState({ isActive: true })).toBe("Active")
    expect(contractState({ isActive: false })).toBe("Closed")
  })
})

describe("solutionNameTaken", () => {
  it("finds the client's solution with the name, ignoring case and the spaces at its ends", () => {
    expect(solutionNameTaken(ALL, "c1", "  product KNOWLEDGE graph ")).toBe(GRAPH)
    expect(solutionNameTaken(ALL, "c1", "Product knowledge graphs")).toBeUndefined()
  })

  it("lets a solution keep its own name in another case, and another client use the name", () => {
    expect(solutionNameTaken(ALL, "c1", "PRODUCT KNOWLEDGE GRAPH", "graph")).toBeUndefined()
    expect(solutionNameTaken(ALL, "c2", "Product knowledge graph")).toBeUndefined()
  })
})

describe("historyEntries", () => {
  it("reads one dated line per entry, newest first, a same-day pair in the order written", () => {
    const text = "2026-02-10 Kickoff, 48-day contract.\n2026-07-15 Go-live.\n2026-03-20: Model v1 approved\n2026-07-15 — Store pilot signed off"
    expect(historyEntries(text)).toEqual([
      { date: "2026-07-15", text: "Go-live." },
      { date: "2026-07-15", text: "Store pilot signed off" },
      { date: "2026-03-20", text: "Model v1 approved" },
      { date: "2026-02-10", text: "Kickoff, 48-day contract." },
    ])
  })

  it("keeps a line with no date as part of the entry above it, and skips blank lines", () => {
    expect(historyEntries("2026-05-12 From the nightly CSV to CDC:\n\n  24 hours of latency were blocking search.\n2026-06-30 Threshold 0.85")).toEqual([
      { date: "2026-06-30", text: "Threshold 0.85" },
      { date: "2026-05-12", text: "From the nightly CSV to CDC:\n24 hours of latency were blocking search." },
    ])
  })

  it("is null, so the text shows as written, when it does not open on a date", () => {
    expect(historyEntries("We moved to CDC in May.\n2026-07-15 Go-live.")).toBeNull()
    expect(historyEntries("2026-07-150 is not a date")).toBeNull()
    expect(historyEntries("   \n")).toBeNull()
  })

  it("never drops text: every line that is not blank is in some entry, or the whole text shows as written", () => {
    const texts = [
      "2026-02-10 Kickoff\nscope: graph only\n2026-03-20 Model v1\n\n- dropped Attribute nodes",
      "2026-02-10\nKickoff without words on the dated line",
      "Kickoff\n2026-03-20 Model v1",
    ]
    for (const text of texts) {
      const entries = historyEntries(text)
      if (!entries) continue
      const shown = entries.map((e) => `${e.date} ${e.text}`).join("\n")
      for (const line of text.split("\n").filter((l) => l.trim())) {
        expect(shown).toContain(line.trim().replace(/^\d{4}-\d{2}-\d{2}\s*/, ""))
      }
    }
  })
})

describe("lineLabel", () => {
  it("finds a short leading label before a colon and a space", () => {
    expect(lineLabel("Zero-result searches: 12% → under 5%")).toBe("Zero-result searches:")
    expect(lineLabel("SAP → graph latency: under 15 minutes")).toBe("SAP → graph latency:")
  })

  it("leaves a sentence, a link and a time alone", () => {
    expect(lineLabel("Duplicates flagged, never deleted: the category manager decides.")).toBeNull()
    expect(lineLabel("https://neo4j.com/docs for the details")).toBeNull()
    expect(lineLabel("10:30 standup with the catalogue team")).toBeNull()
    expect(lineLabel("A label that runs on for far too long to be one: text")).toBeNull()
    expect(lineLabel("Ends with a colon:")).toBeNull()
  })
})

// ─── The road of steps ───────────────────────────────────────────────────────

const stp = (title: string, state: SolutionStep["state"], over: Partial<SolutionStep> = {}): SolutionStep => ({
  title, state, fromMonth: "2026-03", toMonth: null, paidBy: null, goal: null, outcome: null, doneOn: null, ...over,
})

describe("completeStep", () => {
  const road = [stp("Audit", "done", { doneOn: "2026-04-02" }), stp("Tune", "now"), stp("Review", "next"), stp("Hand over", "later")]

  it("marks the Now step Done with its outcome and the day, and makes the next step Now", () => {
    const out = completeStep(road, 1, "Reports under 2 s", "2026-05-20")
    expect(out.map((s) => s.state)).toEqual(["done", "done", "now", "later"])
    expect(out[1]).toMatchObject({ outcome: "Reports under 2 s", doneOn: "2026-05-20" })
    expect(road[1].state).toBe("now")
  })

  it("moves Now past a step that is already Done, and to nobody after the last", () => {
    const skipped = [stp("A", "now"), stp("B", "done"), stp("C", "later")]
    expect(completeStep(skipped, 0, "ok", "2026-05-20").map((s) => s.state)).toEqual(["done", "done", "now"])
    expect(completeStep([stp("A", "now")], 0, "ok", "2026-05-20").map((s) => s.state)).toEqual(["done"])
  })

  it("leaves Now where it is when a step that was not Now is completed", () => {
    expect(completeStep(road, 3, "ok", "2026-05-20").map((s) => s.state)).toEqual(["done", "now", "next", "done"])
  })
})

describe("nowStep", () => {
  it("is the Now step, or undefined", () => {
    expect(nowStep([stp("A", "done"), stp("B", "now")])?.title).toBe("B")
    expect(nowStep([stp("A", "next")])).toBeUndefined()
  })
})

describe("stepContract", () => {
  const opportunities = [{ id: "o1", engagementId: "e1" }, { id: "o2", engagementId: null }]

  it.each([
    ["a won opportunity gives its contract", { type: "opportunity", id: "o1" }, { type: "contract", id: "e1" }],
    ["an open opportunity stays the opportunity", { type: "opportunity", id: "o2" }, { type: "opportunity", id: "o2" }],
    ["a contract stays the contract", { type: "contract", id: "e9" }, { type: "contract", id: "e9" }],
    ["an opportunity no longer there stays as stored", { type: "opportunity", id: "gone" }, { type: "opportunity", id: "gone" }],
  ] as const)("%s", (_, paidBy, expected) => {
    expect(stepContract(stp("A", "next", { paidBy }), opportunities)).toEqual(expected)
  })

  it("is null for a step nobody pays for", () => {
    expect(stepContract(stp("A", "next"), opportunities)).toBeNull()
  })
})

describe("sectionsFor", () => {
  it("lists the kind's sections in order, an Advisory's results as Results and Lessons", () => {
    expect(sectionsFor("advisory").map((s) => [s.key, s.label])).toEqual([
      ["purpose", "Purpose and Target"], ["kpis", "KPIs"], ["results", "Results and Lessons"],
    ])
    expect(sectionsFor("product").map((s) => s.key)).toEqual(["purpose", "requirements", "kpis", "sources", "model", "architecture", "results"])
    expect(sectionsFor("product").find((s) => s.key === "results")?.label).toBe("Results")
  })
})

describe("sectionsFor without a translator", () => {
  // The MCP interview asks in SOLUTION_SECTIONS' English, whatever the catalog says: the words the tools were written with.
  it.each(Object.keys(SOLUTION_KIND_SECTIONS) as SolutionKind[])("is %s's slice of SOLUTION_SECTIONS", (kind) => {
    const expected = SOLUTION_KIND_SECTIONS[kind].map((key) => {
      const { label, question } = SOLUTION_SECTIONS.find((s) => s.key === key)!
      return { key, label: kind === "advisory" && key === "results" ? "Results and Lessons" : label, question }
    })
    expect(sectionsFor(kind)).toEqual(expected)
  })
})

describe("missingSections by kind", () => {
  it("asks only the kind's sections, and every section when the kind is not known", () => {
    const sections = normalizeSolutionSections({ purpose: "Why" })
    expect(missingSections({ sections, kind: "advisory" })).toEqual(["kpis", "results"])
    expect(missingSections({ sections, kind: "product" })).toEqual(["requirements", "kpis", "sources", "model", "architecture", "results"])
  })
})

describe("stepUsage", () => {
  const contract = { id: "e1", contractedDays: 11 }
  // 52 h = 6.5 days; the card's 7 h on another contract and a day after today are not counted.
  const timecards = [
    { engagementId: "e1", date: "2026-10-05", hours: 40 },
    { engagementId: "e1", date: "2026-11-03", hours: 12 },
    { engagementId: "e2", date: "2026-11-03", hours: 7 },
    { engagementId: "e1", date: "2026-11-20", hours: 8 },
  ]

  it("is the days the client page shows for the same contract and hours", () => {
    const page = contractUsage({ engagement: contract, timecards, cells: [{ yearMonth: "2026-11", billableDays: 3 }], today: "2026-11-10" })!
    expect(stepUsage(contract, timecards, "2026-11-10")).toEqual({ used: page.used, total: page.total })
    expect(stepUsage(contract, timecards, "2026-11-10")).toEqual({ used: 6.5, total: 11 })
  })

  it("is null for a contract with no cap", () => {
    expect(stepUsage({ id: "e1", contractedDays: null }, timecards, "2026-11-10")).toBeNull()
  })
})

describe("usageSummary", () => {
  const e1 = { id: "e1", contractedDays: 11, unit: "day" as const }
  const hourly = { id: "e2", contractedDays: 5, unit: "hour" as const }
  const uncapped = { id: "e3", contractedDays: null }
  const timecards = [
    { engagementId: "e1", date: "2026-10-05", hours: 52 },
    { engagementId: "e2", date: "2026-10-05", hours: 8 },
    { engagementId: "e3", date: "2026-10-05", hours: 8 },
  ]
  const opps = [
    { id: "o1", stage: "proposal", engagementId: null },
    { id: "o2", stage: "lead", engagementId: null },
    { id: "o3", stage: "lost", engagementId: null },
  ] as never
  const paid = (title: string, state: SolutionStep["state"], paidBy: SolutionStep["paidBy"]) => stp(title, state, { paidBy })
  const summary = (s: Solution, engagements: never[] = [e1, hourly, uncapped] as never[]) => usageSummary(s, engagements, opps, timecards, "2026-11-10")

  it.each([
    ["the days used and the steps in the pipeline", solution({ id: "a", engagementId: "e1", steps: [paid("A", "now", { type: "contract", id: "e1" }), paid("B", "next", { type: "opportunity", id: "o1" }), paid("C", "later", { type: "opportunity", id: "o2" }), paid("D", "later", { type: "opportunity", id: "o3" })] }), "6.5 of 11 days · 2 steps in the pipeline"],
    ["one step, singular", solution({ id: "b", engagementId: "e1", steps: [paid("B", "next", { type: "opportunity", id: "o1" })] }), "6.5 of 11 days · 1 step in the pipeline"],
    ["the days alone with nothing in the pipeline", solution({ id: "c", engagementId: "e1" }), "6.5 of 11 days"],
    ["hours on an hourly contract, followed from the Now step", solution({ id: "d", engagementId: "e1", steps: [paid("A", "now", { type: "contract", id: "e2" })] }), "8 of 40 hours"],
    ["the pipeline alone with no contract", solution({ id: "e", steps: [paid("B", "next", { type: "opportunity", id: "o1" })] }), "1 step in the pipeline"],
    ["the pipeline alone on a contract with no cap", solution({ id: "f", engagementId: "e3", steps: [paid("B", "next", { type: "opportunity", id: "o1" })] }), "1 step in the pipeline"],
    ["the solution's own contract when the Now step's is gone", solution({ id: "i", engagementId: "e1", steps: [paid("A", "now", { type: "contract", id: "gone" })] }), "6.5 of 11 days"],
    ["nothing with neither", solution({ id: "g" }), null],
  ])("reads %s", (_name, s, expected) => {
    expect(summary(s)).toBe(expected)
  })

  it("says so in words when the days are over the contract's", () => {
    expect(usageSummary(solution({ id: "h", engagementId: "e1" }), [{ ...e1, contractedDays: 5 }] as never[], opps, timecards, "2026-11-10")).toBe("6.5 of 5 days, over budget")
  })
})

describe("pipelineSteps", () => {
  const opps = [
    { id: "o1", stage: "proposal", engagementId: null },
    { id: "o2", stage: "lead", engagementId: null },
    { id: "o3", stage: "lost", engagementId: null },
    { id: "o4", stage: "won", engagementId: "e4" },
  ] as never
  it("lists, with their number, only the steps paid by an open opportunity", () => {
    const road = [
      stp("A", "done", { paidBy: { type: "contract", id: "e1" } }),
      stp("B", "now", { paidBy: { type: "opportunity", id: "o4" } }),
      stp("C", "next", { paidBy: { type: "opportunity", id: "o1" } }),
      stp("D", "later", { paidBy: { type: "opportunity", id: "o3" } }),
      stp("E", "later"),
      stp("F", "later", { paidBy: { type: "opportunity", id: "o2" } }),
      stp("G", "now", { paidBy: { type: "opportunity", id: "o1" } }),
      stp("H", "done", { paidBy: { type: "opportunity", id: "o1" }, outcome: "ok", doneOn: "2026-04-02" }),
    ]
    expect(pipelineSteps(road, opps).map((p) => [p.number, p.step.title, p.opportunity.id])).toEqual([
      [3, "C", "o1"],
      [6, "F", "o2"],
    ])
  })
})

describe("moveStep", () => {
  it.each([
    ["later", 0, 1, ["B", "A", "C"]],
    ["earlier", 2, 1, ["A", "C", "B"]],
    ["to the end", 0, 2, ["B", "C", "A"]],
    ["nowhere past the end", 2, 3, ["A", "B", "C"]],
    ["nowhere before the start", 0, -1, ["A", "B", "C"]],
  ])("%s", (_, from, to, expected) => {
    const road = [stp("A", "done"), stp("B", "now"), stp("C", "next")]
    expect(moveStep(road, from, to).map((s) => s.title)).toEqual(expected)
  })
})

describe("stepWhen", () => {
  it.each([
    [{ fromMonth: "2026-10", toMonth: "2026-11" }, "Oct – Nov 2026"],
    [{ fromMonth: "2026-10", toMonth: "2026-10" }, "Oct 2026"],
    [{ fromMonth: "2026-10", toMonth: null }, "From Oct 2026"],
    [{ fromMonth: "2026-11", toMonth: "2027-02" }, "Nov 2026 – Feb 2027"],
  ])("%j", (months, expected) => expect(stepWhen(months)).toBe(expected))
})

describe("saveStep", () => {
  const road = [stp("A", "done", { outcome: "ok", doneOn: "2026-04-02" }), stp("B", "now"), stp("C", "next")]
  const draft = (over: Partial<Parameters<typeof saveStep>[2]> = {}) => ({
    title: "B", state: "now" as const, fromMonth: "2026-03", toMonth: "", paidBy: null, goal: "", outcome: "", doneOn: "2026-05-20", ...over,
  })
  const steps = (r: ReturnType<typeof saveStep>) => ("steps" in r ? r.steps : [])

  it("adds a step at the end, blanks stored as null", () => {
    const out = steps(saveStep(road, null, draft({ title: " D ", state: "later", goal: " Hand over " }), "2026-05-20"))
    expect(out).toHaveLength(4)
    expect(out[3]).toEqual({ title: "D", state: "later", fromMonth: "2026-03", toMonth: null, paidBy: null, goal: "Hand over", outcome: null, doneOn: null })
  })

  it("marks the Now step Done with its outcome: the day is the one given and the next step becomes Now", () => {
    const out = steps(saveStep(road, 1, draft({ state: "done", outcome: "Live", doneOn: "2026-05-02" }), "2026-05-20"))
    expect(out.map((s) => s.state)).toEqual(["done", "done", "now"])
    expect(out[1]).toMatchObject({ outcome: "Live", doneOn: "2026-05-02" })
  })

  it("asks for the outcome of a step marked Done, and writes nothing without it", () => {
    expect(saveStep(road, 1, draft({ state: "done", outcome: "  " }), "2026-05-20")).toEqual({ errors: ["Say what came of it to mark the step Done"] })
  })

  it.each([
    ["", "Say on which day it was done"],
    ["2026-05-21", "The day it was done can't be in the future"],
    ["0202-10-09", "Invalid date: use YYYY-MM-DD"],
    ["1999-12-31", "Invalid date: use YYYY-MM-DD"],
  ])("refuses a Done step on the day %j", (doneOn, message) => {
    expect(saveStep(road, 1, draft({ state: "done", outcome: "Live", doneOn }), "2026-05-20")).toEqual({ errors: [message] })
  })

  it("takes 2000-01-01, and still reads a stored step dated before it", () => {
    expect(steps(saveStep(road, 1, draft({ state: "done", outcome: "Live", doneOn: "2000-01-01" }), "2026-05-20"))[1].doneOn).toBe("2000-01-01")
    const odd = [stp("A", "done", { outcome: "ok", doneOn: "0202-10-09" })]
    expect(normalizeSolutionSteps(odd)).toEqual(odd)
  })

  it("takes a corrected day for a step already Done, and for one added as Done", () => {
    const done = draft({ title: "A", state: "done", outcome: "ok", doneOn: "2026-03-31" })
    expect(steps(saveStep(road, 0, done, "2026-05-20"))[0].doneOn).toBe("2026-03-31")
    expect(steps(saveStep(road, null, done, "2026-05-20"))[3].doneOn).toBe("2026-03-31")
  })

  it("keeps the day of a step that stays Done, and clears day and outcome when it is reopened", () => {
    const kept = steps(saveStep(road, 0, draft({ title: "A", state: "done", outcome: "Better", doneOn: "2026-04-02" }), "2026-05-20"))
    expect(kept[0]).toMatchObject({ outcome: "Better", doneOn: "2026-04-02" })
    const reopened = steps(saveStep(road, 0, draft({ title: "A", state: "next", outcome: "Better" }), "2026-05-20"))
    expect(reopened[0]).toMatchObject({ state: "next", outcome: null, doneOn: null })
  })

  it("refuses to add a step as Now while another step is Now, as update_solution does", () => {
    expect(saveStep(road, null, draft({ title: "D", state: "now" }), "2026-05-20")).toEqual({ errors: ["Step 2 is Now: mark it Done or set it to Next first"] })
  })

  it("adds a step as Now when no step is Now", () => {
    const open = [stp("A", "done", { outcome: "ok", doneOn: "2026-04-02" }), stp("B", "next")]
    expect(steps(saveStep(open, null, draft({ title: "D", state: "now" }), "2026-05-20")).map((s) => s.state)).toEqual(["done", "next", "now"])
  })

  it("keeps the outcome of a step that is not Done when it is edited", () => {
    const withOutcome = [stp("A", "now", { outcome: "Draft findings" }), stp("B", "next")]
    expect(steps(saveStep(withOutcome, 0, draft({ title: "A2", state: "now", outcome: "Draft findings" }), "2026-05-20"))[0]).toMatchObject({ title: "A2", outcome: "Draft findings", doneOn: null })
  })

  it("refuses to make another step Now while one is Now, and keeps the Now step itself editable", () => {
    expect(saveStep(road, 2, draft({ title: "C", state: "now" }), "2026-05-20")).toEqual({ errors: ["Step 2 is Now: mark it Done or set it to Next first"] })
    expect(steps(saveStep(road, 1, draft({ title: "B2", state: "now" }), "2026-05-20")).map((s) => [s.title, s.state])).toEqual([["A", "done"], ["B2", "now"], ["C", "next"]])
  })

  it("reports the schema's complaint, naming nothing written", () => {
    expect(saveStep(road, 2, draft({ title: "C", state: "next", toMonth: "2026-01" }), "2026-05-20")).toEqual({ errors: ["The end is before the start"] })
    expect(saveStep(road, 2, draft({ title: " ", state: "next" }), "2026-05-20")).toEqual({ errors: ["Name the step"] })
  })
})

describe("roadRow", () => {
  const st = (title: string, state: SolutionStep["state"], over: Partial<SolutionStep> = {}): SolutionStep => ({
    title, state, fromMonth: "2026-10", toMonth: null, paidBy: null, goal: null, outcome: null, doneOn: null, ...over,
  })
  const none = { reachedOn: null, result: null }

  it.each([
    ["Now and the step after it", [st("A", "done"), st("B", "now"), st("C", "next"), st("D", "later")], { done: 1, total: 4, now: { number: 2, title: "B" }, next: "C", reached: false }],
    ["the target when Now is the last step", [st("A", "done"), st("B", "now")], { done: 1, total: 2, now: { number: 2, title: "B" }, next: "The target", reached: false }],
    ["the first open step when none is Now", [st("A", "done"), st("B", "next"), st("C", "later")], { done: 1, total: 3, now: null, next: "B", reached: false }],
    ["nothing on a solution with no steps", [], { done: 0, total: 0, now: null, next: null, reached: false }],
  ])("reads %s", (_name, steps, expected) => {
    expect(roadRow(steps)).toEqual({ ...none, ...expected })
  })

  it("names the stage of the open opportunity behind the next step, and only that", () => {
    const opps = [{ id: "o1", stage: "proposal", engagementId: null }, { id: "o2", stage: "lost", engagementId: null }] as never
    const next = (paidBy: SolutionStep["paidBy"]) => roadRow([st("A", "now"), st("B", "next", { paidBy })], opps).next
    expect(next({ type: "opportunity", id: "o1" })).toBe("B, in Proposal")
    expect(next({ type: "opportunity", id: "o2" })).toBe("B")
    expect(next({ type: "contract", id: "e1" })).toBe("B")
    expect(next(null)).toBe("B")
  })

  it("is reached when every step is done: the last day and the last outcome", () => {
    const steps = [st("A", "done", { doneOn: "2026-07-02", outcome: "first" }), st("B", "done", { doneOn: "2026-07-20", outcome: "Search is one query" })]
    expect(roadRow(steps)).toEqual({ done: 2, total: 2, now: null, next: null, reached: true, reachedOn: "2026-07-20", result: "Search is one query" })
  })
})

describe("lastActivity", () => {
  const entry = (solutionId: string, date: string) => ({ solutionId, date }) as JournalEntry
  const call = (engagementId: string | null, date: string) => ({ engagementId, date }) as Meeting

  it("is the newest day among the solution's entries and its contracts' calls", () => {
    const journal = [entry("s1", "2026-10-02"), entry("s1", "2026-10-09"), entry("s2", "2026-11-30")]
    const meetings = [call("e1", "2026-10-05"), call("e2", "2026-12-01"), call(null, "2026-12-02")]
    expect(lastActivity("s1", ["e1"], journal, meetings)).toBe("2026-10-09")
    expect(lastActivity("s1", ["e1"], journal, [call("e1", "2026-10-15")])).toBe("2026-10-15")
  })

  it("is null with neither", () => {
    expect(lastActivity("s1", ["e1"], [entry("s2", "2026-10-02")], [call("e2", "2026-10-02")])).toBeNull()
  })
})

describe("solutionContractIds", () => {
  it("lists the solution's contract and the contracts its steps follow once, a won opportunity as its contract", () => {
    const paid = (paidBy: SolutionStep["paidBy"]): SolutionStep => ({ title: "x", state: "next", fromMonth: "2026-10", toMonth: null, paidBy, goal: null, outcome: null, doneOn: null })
    const s = solution({ id: "s1", engagementId: "e1", steps: [paid({ type: "contract", id: "e1" }), paid({ type: "opportunity", id: "o1" }), paid({ type: "opportunity", id: "o2" }), paid(null)] })
    expect(solutionContractIds(s, [{ id: "o1", engagementId: "e7" }, { id: "o2", engagementId: null }])).toEqual(["e1", "e7"])
  })
})

describe("followStep", () => {
  const s = (title: string, goal: string | null = null): SolutionStep => ({ title, state: "later", fromMonth: "2026-10", toMonth: null, paidBy: null, goal, outcome: null, doneOn: null })
  const opened = s("Review", "a")
  it.each([
    ["the same step in place", [s("Review", "a"), s("Review", "b")], true, 0],
    ["the same step moved, its title shared", [s("Review", "b"), s("Review", "a")], false, 1],
    ["changed, its title the only one then and now", [s("Other"), s("Review", "x")], true, 1],
    ["gone, the one other of its title left", [s("Review", "b")], false, -1],
    ["changed, its title now on two", [s("Review", "x"), s("Review", "b")], true, -1],
    ["gone", [s("Other")], true, -1],
  ])("%s", (_, steps, soleTitle, at) => expect(followStep(steps, opened, 0, soleTitle)).toBe(at))
})
