/**
 * find_context's matching, linking and ordering: a pure function over records. Invented names only.
 */
import { describe, expect, it } from "vitest"

import { engagementLabel } from "@/lib/engagements"
import { findContext, type ContextRecords } from "@/lib/mcp/tools/find-context"

import type { Client, Engagement, JournalEntry, Meeting, Opportunity, Solution, SolutionStep, Task } from "@/types/crm"

const at = new Date("2026-01-01T00:00:00Z")
const base = { userId: "u", createdAt: at, updatedAt: at }
const client = (id: string, over: Partial<Client> = {}): Client => ({
  ...base, id, name: id, vatNumber: null, email: null, contactName: null, contactPhone: null, notes: null, isActive: true, ...over,
})
const contract = (id: string, over: Partial<Engagement> = {}): Engagement => ({
  ...base, id, clientId: "c1", name: id, opportunityId: null, dailyRate: 500, vatApplicable: true, contractedDays: null,
  defaultDaysPerMonth: 5, startMonth: null, endMonth: null, endDate: null, isActive: true, notes: null, ...over,
})
const deal = (id: string, over: Partial<Opportunity> = {}): Opportunity => ({
  ...base, id, clientId: "c1", title: id, stage: "lead", probability: 10, dailyRate: 500, estimatedDaysPerMonth: 5,
  estimatedDurationMonths: 1, expectedStartMonth: null, vatApplicable: true, nextActionDate: null, nextActionNote: null,
  notes: null, lostReason: null, closedAt: null, engagementId: null, ...over,
})
const solution = (id: string, over: Partial<Solution> = {}): Solution => ({
  ...base, id, clientId: "c1", engagementId: null, name: id, kind: "product", target: null, steps: [], status: "building",
  domain: null, stack: [], sections: {} as Solution["sections"], entities: [], relations: [], ...over,
})
const step = (over: Partial<SolutionStep> = {}): SolutionStep => ({
  title: "Step", state: "now", fromMonth: "2026-01", toMonth: null, paidBy: null, goal: null, outcome: null, doneOn: null, ...over,
})
const call = (id: string, text: string, over: Partial<Meeting> = {}): Meeting => ({
  ...base, id, clientId: "c1", engagementId: null, date: "2026-03-01", time: null, health: null, text, ...over,
})
const task = (id: string, title: string, over: Partial<Task> = {}): Task => ({
  ...base, id, clientId: "c1", engagementId: null, title, dueDate: null, notes: null, isDone: false, startedAt: null, labels: [], ...over,
})
const entry = (id: string, text: string, over: Partial<JournalEntry> = {}): JournalEntry => ({
  ...base, id, solutionId: null, engagementId: null, clientId: "c1", kind: "work", date: "2026-03-01", time: null, follows: null,
  replaces: null, stepTitle: null, text, decisions: [], links: [], next: null, source: null, ...over,
})

const none: ContextRecords = { clients: [client("c1", { name: "Northgate" })], engagements: [], opportunities: [], solutions: [], meetings: [], tasks: [], journal: [] }
const records = (over: Partial<ContextRecords>): ContextRecords => ({ ...none, ...over })
const find = (words: string[], over: Partial<ContextRecords>, clientId?: string) => findContext(records(over), { words, clientId })
const ids = (words: string[], over: Partial<ContextRecords>, clientId?: string) => find(words, over, clientId).matches.map((m) => m.id)
const calls = (...texts: string[]) => ({ meetings: texts.map((t, i) => call(`m${i}`, t)) })
const hits = (words: string[], text: string) => ids(words, calls(text)).length === 1

describe("words", () => {
  it.each<[string, string, boolean]>([
    ["dictation", "Voice DICTATION today", true],
    ["qualita", "Controllo qualità", true],
    ["qualità", "controllo qualita", true],
    ["qualita", "controllo qualita\u0300", true],
    ["fattur", "le fatture e la fattura", true],
    ["lite", "gli elite", false],
    ["invoice", "an e-invoice", true],
    ["offerta", "l'offerta", true],
    ["offerta", "l\u2019offerta", true],
    ["SAP", "non voglio sapere", false],
    ["pec", "le pecore", false],
    ["pec", "mandato via pec, ieri", true],
    ["C++", "we write C++ here", true],
    ["C++", "we write C here", false],
    [".NET", "an ASP.NET app", true],
    [".NET", "a netted app", false],
    ["(x", "f(x) = 1", true],
    ["(x", "xylophone", false],
    ["a.b", "see a.b now", true],
    ["a.b", "see axb now", false],
    ["voice dictation", "about voice\n  dictation today", true],
    ["voice dictation", "voice of dictation", false],
    ["data", "a database", true],
    ["dat", "a database", false],
    ["dictation", "2dictation", false],
  ])("%j in %j: %s", (word, text, expected) => {
    expect(hits([word], text)).toBe(expected)
  })

  it("keeps a record with any of them, and counts a word given twice once", () => {
    const out = find(["Alpha", "alpha", "àlpha", "beta", "gamma"], calls("alpha one", "beta two", "delta"))
    expect(out.matches.map((m) => [m.id, m.words])).toEqual([["m0", ["Alpha"]], ["m1", ["beta"]]])
    expect(out.missing).toEqual(["gamma"])
    expect(find(["gamma", "beta", "delta"], calls("beta")).missing).toEqual(["gamma", "delta"])
  })

  it("refuses words that are cleaned to nothing", () => {
    expect(() => find(["\u0301\u0301"], {})).toThrow("Pass at least one word")
  })
})

describe("fields", () => {
  const amendments = [{ from: "2026-02", dailyRate: null, addedDays: null, lastDay: null, lastDayBefore: null, note: "zz-amend" }]
  const s = (over: Partial<Solution>) => ({ solutions: [solution("s1", over)] })
  it.each<[string, string, Partial<ContextRecords>]>([
    ["client", "name", { clients: [client("zz-name")] }],
    ["client", "contact name", { clients: [client("c", { contactName: "zz-x" })] }],
    ["client", "email", { clients: [client("c", { email: "zz-x@example.com" })] }],
    ["client", "VAT number", { clients: [client("c", { vatNumber: "zz-1" })] }],
    ["client", "notes", { clients: [client("c", { notes: "zz-x" })] }],
    ["contract", "name", { engagements: [contract("zz-x")] }],
    ["contract", "notes", { engagements: [contract("e", { notes: "zz-x" })] }],
    ["contract", "amendment note", { engagements: [contract("e", { amendments })] }],
    ["deal", "title", { opportunities: [deal("zz-x")] }],
    ["deal", "notes", { opportunities: [deal("d", { notes: "zz-x" })] }],
    ["deal", "next action note", { opportunities: [deal("d", { nextActionNote: "zz-x" })] }],
    ["deal", "lost reason", { opportunities: [deal("d", { lostReason: "zz-x" })] }],
    ["solution", "name", { solutions: [solution("zz-x")] }],
    ["solution", "domain", s({ domain: "zz-x" })],
    ["solution", "target", s({ target: "zz-x" })],
    ["solution", "stack", s({ stack: ["neo4j", "zz-x"] })],
    ...["purpose", "requirements", "kpis", "sources", "model", "architecture", "steps", "history", "results"].map(
      (key): [string, string, Partial<ContextRecords>] => ["solution", key, s({ sections: { [key]: "zz-x" } as unknown as Solution["sections"] })],
    ),
    ["solution", "step 2 title", s({ steps: [step(), step({ title: "zz-x" })] })],
    ["solution", "step 1 goal", s({ steps: [step({ goal: "zz-x" })] })],
    ["solution", "step 1 outcome", s({ steps: [step({ outcome: "zz-x" })] })],
    ["solution", "entity name", s({ entities: [{ name: "zz-x", source: null, notes: null }] })],
    ["solution", "entity source", s({ entities: [{ name: "E", source: "zz-x", notes: null }] })],
    ["solution", "entity notes", s({ entities: [{ name: "E", source: null, notes: "zz-x" }] })],
    ["solution", "relation", s({ relations: [{ from: "A", type: "zz-x", to: "B" }] })],
    ["call", "text", calls("zz-x")],
    ["task", "title", { tasks: [task("t", "zz-x")] }],
    ["task", "notes", { tasks: [task("t", "T", { notes: "zz-x" })] }],
    ["task", "labels", { tasks: [task("t", "T", { labels: ["zz-x"] })] }],
    ["journal", "text", { journal: [entry("j", "zz-x")] }],
    ["journal", "decision", { journal: [entry("j", "J", { decisions: ["zz-x"] })] }],
    ["journal", "link", { journal: [entry("j", "J", { links: ["https://example.com/zz-x"] })] }],
    ["journal", "next step", { journal: [entry("j", "J", { next: "zz-x" })] }],
    ["journal", "source", { journal: [entry("j", "J", { source: "zz-x" })] }],
    ["journal", "step title", { journal: [entry("j", "J", { stepTitle: "zz-x" })] }],
  ])("finds a %s by its %s", (kind, field, over) => {
    const out = find(["zz"], { clients: [], ...over })
    expect(out.matches.map((m) => [m.kind, m.lines.map((l) => l.field)])).toEqual([[kind, [field]]])
  })

  it("does not take the client's or the contract's name for a record's own text", () => {
    const over = { engagements: [contract("e", { name: null })], journal: [entry("j", "Loaded data", { engagementId: "e" })] }
    expect(find(["northgate"], over).matches.map((m) => m.kind)).toEqual(["client"])
    // The label made up from the rate is not the contract's name either.
    expect(ids(["500"], over)).toEqual([])
    expect(find(["loaded"], over).matches[0]).toMatchObject({ client: "Northgate", clientId: "c1" })
  })
})

describe("lines", () => {
  const lines = (words: string[], text: string) => find(words, calls(text)).matches[0]!

  it("gives the line with the word, not the text", () => {
    const m = lines(["pipeline"], "Hello\nWe built the pipeline.\nBye")
    expect(m.lines).toEqual([{ field: "text", text: "We built the pipeline." }])
    expect(m).not.toHaveProperty("moreLines")
    expect(m.name).toBe("Hello")
  })

  it("cuts a long line around the word, marking where it cut", () => {
    const [line] = lines(["needle"], `${"hay ".repeat(300)}needle ${"straw ".repeat(300)}`).lines
    expect(line!.text).toMatch(/^\.\.\..*needle.*\.\.\.$/)
    expect(line!.text.length).toBeLessThanOrEqual(246)
  })

  it("keeps the word in the cut when accents are two characters", () => {
    const [line] = lines(["citta"], `${"e\u0300 ".repeat(400)}citta\u0300 ${"fine ".repeat(100)}`).lines
    expect(line!.text).toContain("citta\u0300")
  })

  const texts = (words: string[], text: string) => lines(words, text).lines.map((l) => l.text)

  it("shows every word it says a long line has", () => {
    const m = lines(["fattura", "pagata"], `Mandata la fattura a Northgate. ${"x ".repeat(175)}Risulta pagata il 3 settembre.`)
    expect(m.words).toEqual(["fattura", "pagata"])
    expect(m.lines.map((l) => [/fattura/.test(l.text), /pagata/.test(l.text)])).toEqual([[true, false], [false, true]])
    expect(m).not.toHaveProperty("moreLines")
  })

  it("counts mentions far apart in one line as separate excerpts", () => {
    const m = lines(["needle"], Array(5).fill("needle").join(` ${"hay ".repeat(87)}`))
    expect(m.lines).toHaveLength(3)
    expect(m.moreLines).toBe(2)
  })

  it("gives one excerpt for words close together in a long line", () => {
    const m = lines(["alpha", "beta"], `${"hay ".repeat(100)}alpha and beta ${"straw ".repeat(100)}`)
    expect(m.lines).toHaveLength(1)
    expect(m.lines[0]!.text).toContain("alpha and beta")
    expect(m).not.toHaveProperty("moreLines")
  })

  it("shows as many different words as the three can hold", () => {
    expect(texts(["invoiced", "paid"], "invoiced a\ninvoiced b\ninvoiced c\npaid d")).toEqual(["invoiced a", "paid d", "invoiced b"])
  })

  it("shows one stretch of text once, both sides of a phrase over a line end", () => {
    const m = lines(["voice", "dictation", "voice dictation"], "We tried voice\ndictation today")
    expect(m.lines).toEqual([{ field: "text", text: "We tried voice dictation today" }])
    expect(m).not.toHaveProperty("moreLines")
    expect(texts(["voice dictation"], "about voice\ndictation today\nbye")).toEqual(["about voice dictation today"])
  })

  it("keeps a phrase whole however much white space is inside it", () => {
    expect(texts(["voice dictation"], `voice${" ".repeat(300)}dictation`)).toEqual(["voice dictation"])
  })

  it("keeps some text before the word in a cut", () => {
    const [line] = texts(["needle"], `${"hay ".repeat(300)}needle ${"straw ".repeat(300)}`)
    expect(line!.indexOf("needle")).toBeGreaterThanOrEqual(70)
  })

  it("never cuts an emoji in half, in a line or in a name", () => {
    const halves = /\p{Surrogate}/u
    const [line] = texts(["needle"], `a${"\u{1F600}".repeat(200)} needle ${"\u{1F600}".repeat(200)}`)
    expect(line).toContain("needle")
    expect(line).not.toMatch(halves)
    const m = lines(["more"], `${"a".repeat(79)}\u{1F600} more`)
    expect(m.name).not.toMatch(halves)
  })

  it("gives three lines, those with most words first, and counts the rest", () => {
    const m = lines(["one", "two"], "one a\none b\nnothing\none c\none and two\none d")
    expect(m.lines.map((l) => l.text)).toEqual(["one and two", "one a", "one b"])
    expect(m.moreLines).toBe(2)
  })

  it("names a call by the start of its first line", () => {
    expect(lines(["x1"], `x1 ${"long ".repeat(40)}`).name.length).toBeLessThanOrEqual(83)
  })
})

describe("order", () => {
  it("puts a rare word over two common ones", () => {
    const common = Array.from({ length: 60 }, (_, i) => call(`m${i}`, "Mandata ai clienti la voce di spesa", { date: "2026-09-09" }))
    const meetings = [...common, call("rare", "La dettatura funziona", { date: "2026-01-01" })]
    // A name carrying a common word does not lift it either.
    expect(ids(["dettatura", "voce", "AI"], { meetings, engagements: [contract("Voce")] })[0]).toBe("rare")
  })

  it.each<[string, Partial<ContextRecords>]>([
    ["a contact name", { clients: [client("aaa", { contactName: "zz" }), client("zz-b")] }],
    ["an entity name", { solutions: [solution("aaa", { entities: [{ name: "zz", source: null, notes: null }] }), solution("zz-b")] }],
    ["a step title", { solutions: [solution("aaa", { steps: [step({ title: "zz" })] }), solution("zz-b")] }],
  ])("does not take %s for the record's own name", (_what, over) => {
    expect(ids(["zz"], { clients: [], ...over })).toEqual(["zz-b", "aaa"])
  })

  it("measures how rare a word is among the client's records when kept to one", () => {
    const meetings = [
      call("x", "alpha"),
      ...Array.from({ length: 4 }, (_, i) => call(`y${i}`, "beta gamma")),
      ...Array.from({ length: 15 }, (_, i) => call(`n${i}`, "noise", { clientId: "c2" })),
    ]
    const words = ["alpha", "beta", "gamma"]
    expect(ids(words, { meetings }, "c1")[0]).toBe("x")
    expect(ids(words, { meetings })[0]).toBe("y0")
  })

  it("puts a record with more words over one with some of them, then a rare word over a common one, then the newest", () => {
    const meetings = [
      call("common", "alpha", { date: "2026-09-09" }),
      call("rare", "beta", { date: "2026-01-01" }),
      call("both", "alpha beta", { date: "2025-01-01" }),
      call("older", "alpha", { date: "2026-02-02" }),
    ]
    const tasks = [task("undated", "T", { notes: "alpha" })]
    expect(ids(["alpha", "beta"], { meetings, tasks })).toEqual(["both", "rare", "common", "older", "undated"])
  })

  it("puts the contract called after the word above forty newer entries that mention it", () => {
    const journal = Array.from({ length: 40 }, (_, i) => entry(`j${i}`, "Umbrella work", { date: "2026-12-01" }))
    expect(ids(["umbrella"], { journal, engagements: [contract("Umbrella - Phase 1")] })[0]).toBe("Umbrella - Phase 1")
  })

  it("orders ties the same way whatever order the records are read in", () => {
    const meetings = ["b", "a", "c"].map((id) => call(id, "same text"))
    expect(ids(["same"], { meetings })).toEqual(["a", "b", "c"])
    expect(ids(["same"], { meetings: [...meetings].reverse() })).toEqual(["a", "b", "c"])
  })
})

describe("linked", () => {
  const world: Partial<ContextRecords> = {
    engagements: [contract("e1", { name: "Alpha contract", opportunityId: "d1", notes: "zz" })],
    opportunities: [deal("d1", { title: "Alpha deal", notes: "zz" }), deal("d2", { title: "Payer deal", engagementId: null, notes: "zz" })],
    solutions: [
      solution("s1", { name: "Alpha solution", engagementId: "e1", target: "zz" }),
      solution("s2", { name: "Paid solution", steps: [step({ paidBy: { type: "contract", id: "e1" } }), step({ paidBy: { type: "opportunity", id: "d2" } })], target: "zz" }),
    ],
    meetings: [call("m1", "zz call", { engagementId: "e1" })],
    tasks: [task("t1", "zz task", { engagementId: "e1", clientId: null })],
    journal: [
      entry("old", "zz old"),
      entry("prev", "zz prev"),
      entry("j1", "zz entry", { engagementId: "e1", solutionId: "s1", follows: "prev", replaces: "old" }),
    ],
  }
  const linked = (id: string, over: Partial<ContextRecords> = world) =>
    find(["zz", "northgate"], over).matches.find((m) => m.id === id)!.linked?.map((l) => `${l.kind}:${l.id}`).sort() ?? []

  it.each<[string, string[]]>([
    ["c1", ["contract:e1", "deal:d1", "deal:d2", "solution:s1", "solution:s2"]],
    ["e1", ["deal:d1", "solution:s1", "solution:s2"]],
    ["d1", ["contract:e1"]],
    ["d2", ["solution:s2"]],
    ["s1", ["contract:e1"]],
    ["s2", ["contract:e1", "deal:d2"]],
    ["m1", ["contract:e1"]],
    ["t1", ["contract:e1"]],
    ["j1", ["contract:e1", "journal:old", "journal:prev", "solution:s1"]],
    ["prev", []],
  ])("%s: %j", (id, expected) => {
    expect(linked(id)).toEqual(expected)
  })

  it("lists by kind, then by name", () => {
    const over = {
      engagements: [contract("e2", { name: "Zeta" }), contract("e1", { name: "Alpha" })],
      opportunities: [deal("d1", { title: "Beta" })],
      solutions: [solution("s1", { name: "Aaa" })],
    }
    expect(find(["northgate"], over).matches[0]!.linked!.map((l) => l.name)).toEqual(["Alpha", "Zeta", "Beta", "Aaa"])
  })

  it("follows a deal's contract from either side", () => {
    const over = { engagements: [contract("e1", { notes: "zz" })], opportunities: [deal("d1", { engagementId: "e1", notes: "zz" })] }
    expect(linked("e1", over)).toEqual(["deal:d1"])
    expect(linked("d1", over)).toEqual(["contract:e1"])
  })

  it("leaves nothing for a record that is gone", () => {
    const over = {
      clients: [],
      engagements: [contract("e1", { opportunityId: "gone", notes: "zz" })],
      solutions: [solution("s1", { engagementId: "gone", target: "zz" })],
      journal: [entry("j1", "zz", { engagementId: "gone", solutionId: "gone", follows: "gone", replaces: "gone" })],
    }
    const out = find(["zz"], over)
    expect(out.matches.map((m) => [m.client, m.clientId, m.linked])).toEqual(Array(3).fill([null, null, undefined]))
  })

  it("lists no other client's record when kept to one client", () => {
    const over = {
      clients: [client("c1"), client("c2")],
      engagements: [contract("theirs", { clientId: "c2" })],
      solutions: [solution("s1", { target: "zz", steps: [step({ paidBy: { type: "contract", id: "theirs" } })] })],
    }
    expect(find(["zz"], over).matches[0]!.linked).toHaveLength(1)
    expect(find(["zz"], over, "c1").matches[0]!.linked).toBeUndefined()
  })

  it("never lists the record itself, and caps at ten", () => {
    const engagements = Array.from({ length: 13 }, (_, i) => contract(`e${i}`))
    const out = find(["northgate"], { engagements, journal: [entry("j", "northgate", { follows: "j" })] })
    const byId = new Map(out.matches.map((m) => [m.id, m]))
    expect(byId.get("c1")!.linked).toHaveLength(10)
    expect(byId.get("c1")!.moreLinked).toBe(3)
    expect(byId.get("j")!.linked).toBeUndefined()
  })
})

describe("state", () => {
  it("says archived, closed, the deal's stage, done, and which decision took over", () => {
    const out = find(["zz"], {
      clients: [client("c1", { notes: "zz", isActive: false })],
      engagements: [contract("e1", { notes: "zz", isActive: false }), contract("e2", { notes: "zz" })],
      opportunities: [deal("d1", { notes: "zz", stage: "lost" })],
      solutions: [solution("s1", { target: "zz", status: "retired" })],
      tasks: [task("t1", "zz", { isDone: true }), task("t2", "zz")],
      journal: [
        entry("old", "zz", { kind: "decision" }),
        entry("new", "zz", { kind: "decision", replaces: "old", date: "2026-04-01" }),
        entry("ev", "zz", { kind: "event" }),
      ],
    })
    expect(Object.fromEntries(out.matches.map((m) => [m.id, [m.state, m.replacedBy]]))).toEqual({
      c1: ["archived", undefined], e1: ["closed", undefined], e2: [undefined, undefined], d1: ["Lost", undefined],
      s1: ["retired", undefined], t1: ["done", undefined], t2: [undefined, undefined],
      old: ["decision", "new"], new: ["decision", undefined], ev: ["event", undefined],
    })
    expect(out.matches.find((m) => m.id === "e2")!.linked).toBeUndefined()
  })
})

describe("replaced decisions", () => {
  const decision = (id: string, over: Partial<JournalEntry> = {}) => entry(id, "zz", { kind: "decision", ...over })
  const replacedBy = (journal: JournalEntry[]) => Object.fromEntries(find(["zz"], { clients: [], journal }).matches.map((m) => [m.id, m.replacedBy]))

  it("names the decision that stands today, not the first one that took over", () => {
    const journal = [decision("a"), decision("b", { replaces: "a", date: "2026-04-01" }), decision("c", { replaces: "b", date: "2026-05-01" })]
    expect(replacedBy(journal)).toEqual({ a: "c", b: "c", c: undefined })
  })

  it("takes the latest of two that replace the same one", () => {
    const journal = [decision("a"), decision("new", { replaces: "a", date: "2026-05-01" }), decision("old", { replaces: "a", date: "2026-04-01" })]
    expect(replacedBy(journal).a).toBe("new")
  })
})

describe("the reply's fields", () => {
  it("gives the day of a call, an entry and a task's due date, and none where there is none", () => {
    const out = find(["zz"], {
      meetings: [call("m1", "zz", { date: "2026-03-02" })],
      journal: [entry("j1", "zz", { date: "2026-03-03" })],
      tasks: [task("t1", "zz", { dueDate: new Date(2026, 2, 4) }), task("t2", "zz")],
    })
    expect(Object.fromEntries(out.matches.map((m) => [m.id, m.date]))).toEqual({ m1: "2026-03-02", j1: "2026-03-03", t1: "2026-03-04", t2: undefined })
  })

  it("names a contract with no name by its label", () => {
    const e = contract("e1", { name: null, notes: "zz" })
    expect(find(["zz"], { engagements: [e] }).matches[0]!.name).toBe(engagementLabel(e))
  })
})

describe("what was searched", () => {
  const over: Partial<ContextRecords> = {
    clients: [client("c1", { name: "Northgate" }), client("c2", { name: "Harbor" })],
    meetings: [call("m1", "zz"), call("m2", "zz", { clientId: "c2" })],
    tasks: [task("t1", "zz", { clientId: null, engagementId: "e2" }), task("t2", "other")],
    engagements: [contract("e2", { clientId: "c2" })],
  }

  it("counts every kind, zero included, and the kinds that matched", () => {
    const out = find(["zz"], over)
    expect(out.searched).toEqual({ client: 2, contract: 1, deal: 0, solution: 0, call: 2, task: 2, journal: 0 })
    expect(out.found).toEqual({ call: 2, task: 1 })
  })

  it("counts and searches only the client's, a task through its contract", () => {
    const out = find(["zz"], over, "c2")
    expect(out.searched).toEqual({ client: 1, contract: 1, deal: 0, solution: 0, call: 1, task: 1, journal: 0 })
    expect(out.matches.map((m) => [m.id, m.client])).toEqual([["t1", "Harbor"], ["m2", "Harbor"]])
  })
})

describe("the owner's questions", () => {
  const workspace: ContextRecords = {
    clients: [
      client("c1", { name: "Northgate Partners" }),
      client("c2", { name: "Harbor Foods" }),
      client("c3", { name: "Lumen Health" }),
    ],
    engagements: [
      contract("um1", { clientId: "c1", name: "Umbrella - Phase 1", isActive: false }),
      contract("um2", { clientId: "c1", name: "Umbrella - Phase 2" }),
      contract("um3", { clientId: "c1", name: "Umbrella support" }),
      contract("hb", { clientId: "c2", name: "Warehouse data", notes: "Il cliente contesta l'ultima fattura: contestazione aperta sulle ore." }),
      contract("lm", { clientId: "c3", name: "Patient records", notes: "Monthly support, data loading and reports." }),
    ],
    opportunities: [deal("dl", { clientId: "c2", title: "Reporting dashboard", notes: "They want a client report and data exports." })],
    solutions: [
      solution("dict", { clientId: "c3", name: "Clinical notes", target: "Doctors use voice dictation on the ward." }),
      solution("view", { clientId: "c2", name: "One customer view", target: "Join duplicate customer records into one profile per person." }),
      solution("mail", {
        clientId: "c1", name: "Order intake",
        sections: { architecture: "Reads the shared mailbox over IMAP and files each order." } as Solution["sections"],
      }),
    ],
    meetings: [
      call("call-dict", "We talked about dictation and how the report reads it back.", { clientId: "c3", date: "2026-05-02" }),
      call("call-tr", "La dettatura va bene, la trascrizione sbaglia i nomi dei farmaci.", { clientId: "c3", date: "2026-05-09" }),
      call("call-off", "When the connection drops the app works offline and syncs later.", { clientId: "c2" }),
      call("call-noise", "Weekly status: data loading, reports, customer support, next steps.", { clientId: "c2" }),
      call("call-um", "Kick-off with the end customer for the second phase.", { clientId: "c1", engagementId: "um2" }),
    ],
    tasks: [
      task("t-dict", "Try dictation with one user", { clientId: "c3" }),
      task("t-inv", "Invoice the 4 remaining days to Northgate, still to invoice", { clientId: "c1" }),
      task("t-off", "Test offline mode on the tablet", { clientId: "c2" }),
      task("t-rep", "Send the monthly report", { clientId: "c2" }),
      task("t-data", "Check the data loading", { clientId: "c3" }),
    ],
    journal: [
      entry("j-paid", "The remaining days to Northgate were invoiced and paid; nothing still to invoice.", { clientId: "c1", date: "2026-09-01" }),
      entry("j-load", "Loaded customer data and fixed a report.", { clientId: "c2", date: "2026-09-02" }),
      entry("j-merge", "Matching rules so duplicate clients merge.", { clientId: "c2", solutionId: "view" }),
      entry("j-mail", "Mailbox parsing over IMAP works for PDF orders.", { clientId: "c1", solutionId: "mail" }),
      entry("j-misc", "Data model review and support.", { clientId: "c3" }),
      entry("j-dispute", "Payment dispute: the customer will not pay until the hours are explained.", { clientId: "c2" }),
    ],
  }

  it.each<[string, string[], string[]]>([
    ["where did we talk about dictation?", ["dictation", "dettatura", "voice"], ["dict", "call-dict", "call-tr", "t-dict"]],
    ["what do we have with Umbrella?", ["Umbrella"], ["um1", "um2", "um3"]],
    ["what is still to invoice for Northgate?", ["invoice", "fattur", "Northgate"], ["t-inv", "j-paid"]],
    ["speech recognition", ["speech recognition", "dettatura", "trascrizione", "transcription"], ["call-tr"]],
    ["what happens when the connection drops?", ["offline", "connection drops", "senza rete", "sync"], ["call-off", "t-off"]],
    ["joining duplicate customer records", ["duplicate", "duplicat", "merge", "customer view", "one profile"], ["view", "j-merge"]],
    ["reading email automatically", ["email", "mailbox", "IMAP", "posta"], ["mail", "j-mail"]],
    ["a client disputing a payment", ["contestazione", "contesta", "dispute", "not pay"], ["hb", "j-dispute"]],
  ])("%s", (_question, words, expected) => {
    const first = findContext(workspace, { words }).matches.slice(0, 5).map((m) => m.id)
    expect(first).toEqual(expect.arrayContaining(expected))
  })
})
