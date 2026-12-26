import { describe, expect, it } from "vitest"

import {
  assertJournalLinks,
  currentDecision,
  journalCascade,
  linkOptions,
  openThreads,
  previousEntry,
  replacementOf,
  replaceOptions,
  threadState,
} from "@/lib/journal-threads"

import type { JournalEntry } from "@/types"

const entry = (id: string, o: Partial<JournalEntry> = {}): JournalEntry => ({
  id, userId: "u1", solutionId: "s1", engagementId: null, clientId: "c1", kind: "work", date: "2026-11-01", time: null,
  follows: null, replaces: null, stepTitle: null, text: id, decisions: [], links: [], next: null, source: null,
  createdAt: new Date(0), updatedAt: new Date(0), ...o,
})

describe("threads", () => {
  const all = [
    entry("a", { next: "n" }),
    entry("b", { follows: "a", next: "n" }),
    entry("c", { follows: "a", next: null }),
    entry("d", { follows: "gone", next: "n", date: "2026-11-08" }),
    // A cycle written by hand: nothing in it is open, and nothing hangs.
    entry("x", { follows: "y", next: "n" }),
    entry("y", { follows: "x", next: "n" }),
    entry("z", { follows: "z", next: "n", date: "2026-11-09" }),
  ]

  it.each([
    ["a", "pickedUp"], ["b", "open"], ["c", "closed"], ["d", "open"], ["x", "pickedUp"], ["z", "open"],
  ])("%s is %s", (id, state) => {
    expect(threadState(all, all.find((e) => e.id === id)!)).toBe(state)
  })

  it("lists what is open, oldest first, with the calendar days it has waited", () => {
    expect(openThreads(all, "2026-11-10").map((t) => [t.entry.id, t.days])).toEqual([["b", 9], ["d", 2], ["z", 1]])
  })

  it("orders one day by the entry's time, not by when it was typed in", () => {
    const day = [entry("late", { next: "n", time: "17:00" }), entry("early", { next: "n", time: "09:00", createdAt: new Date(1) })]
    expect(openThreads(day, "2026-11-10").map((t) => t.entry.id)).toEqual(["early", "late"])
  })

  it.each([["as written", false], ["reversed", true]])("reads a decision replaced twice by its later replacement, entries %s", (_, reversed) => {
    const twice = [entry("p", { kind: "decision" }), entry("q", { kind: "decision", replaces: "p" }), entry("r", { kind: "decision", replaces: "p", date: "2026-11-02" })]
    expect(currentDecision(reversed ? twice.reverse() : twice, "p")?.id).toBe("r")
  })

  it("offers to replace no decision that takes over from the edited one, however far down", () => {
    const line = [entry("p"), entry("q", { replaces: "p" }), entry("r", { replaces: "q" }), entry("s")]
    expect(linkOptions(line, { solutionId: "s1", engagementId: null }, "p", "replaces").map((e) => e.id)).toEqual(["s"])
  })

  it("reads a missing pointer as a thread that starts there", () => {
    expect(all.map((e) => previousEntry(all, e)?.id ?? null)).toEqual([null, "a", "a", null, "y", "x", null])
  })

  it("follows replacements to the current decision, through a cycle too", () => {
    const decisions = [entry("p", { kind: "decision" }), entry("q", { kind: "decision", replaces: "p" }), entry("r", { kind: "decision", replaces: "q" })]
    expect(currentDecision(decisions, "p")?.id).toBe("r")
    expect(replacementOf(decisions, "p")?.id).toBe("q")
    expect(replacementOf(decisions, "r")).toBeNull()
    expect(currentDecision([entry("m", { replaces: "n" }), entry("n", { replaces: "m" })], "m")?.id).toBe("n")
  })

  it("offers the entries of the same contract or solution, never itself or what follows it", () => {
    const entries = [
      entry("a"), entry("b", { follows: "a" }), entry("c", { follows: "b" }),
      entry("other", { solutionId: "s2" }), entry("contract", { solutionId: null, engagementId: "e1" }),
    ]
    expect(linkOptions(entries, { solutionId: "s1", engagementId: "e1" }, "b").map((e) => e.id)).toEqual(["a", "contract"])
    expect(linkOptions(entries, { solutionId: "s2", engagementId: null }, null).map((e) => e.id)).toEqual(["other"])
  })
})

describe("cascades", () => {
  const thread = [
    entry("a", { engagementId: "e1" }),
    entry("b", { engagementId: "e1", solutionId: null, follows: "a" }),
    entry("c", { engagementId: "e1", solutionId: null, follows: "b" }),
    entry("d", { engagementId: "e1", follows: "c" }),
    entry("p", { kind: "decision" }),
    entry("q", { kind: "decision", replaces: "p" }),
    entry("r", { kind: "decision", replaces: "q" }),
  ]

  it("points the followers of a deleted entry at the one before it, and a replacement at what it had replaced", () => {
    expect(journalCascade(thread, (e) => (e.id === "b" ? "delete" : null))).toEqual({ deletes: ["b"], updates: [{ id: "c", fields: { follows: "a" } }] })
    expect(journalCascade(thread, (e) => (e.id === "q" ? "delete" : null))).toEqual({ deletes: ["q"], updates: [{ id: "r", fields: { replaces: "p" } }] })
    expect(journalCascade(thread, (e) => (e.id === "p" ? "delete" : null))).toEqual({ deletes: ["p"], updates: [{ id: "q", fields: { replaces: null } }] })
  })

  it("walks past every entry that goes, keeping the change of one that stays", () => {
    const out = journalCascade(thread, (e) => (e.engagementId !== "e1" ? null : e.solutionId ? { engagementId: null } : "delete"))
    expect(out.deletes).toEqual(["b", "c"])
    expect(out.updates).toEqual([{ id: "a", fields: { engagementId: null } }, { id: "d", fields: { engagementId: null, follows: "a" } }])
  })
})

describe("assertJournalLinks", () => {
  const stored = [entry("a"), entry("far", { solutionId: "s2" }), entry("d", { kind: "decision" })]
  const read = {
    entry: async (id: string) => stored.find((e) => e.id === id) ?? null,
    engagement: async (id: string) => ({ e1: { clientId: "c1" }, e9: { clientId: "c9" } })[id] ?? null,
    solution: async (id: string) => ({ s1: { clientId: "c1" }, s2: { clientId: "c1" } })[id] ?? null,
  }

  it.each<[string, Partial<JournalEntry>, boolean]>([
    ["a contract and a follow of the same solution", { engagementId: "e1", follows: "a", replaces: "d" }, true],
    ["a contract of another client", { engagementId: "e9" }, false],
    ["a missing contract", { engagementId: "nope" }, false],
    ["a missing solution", { solutionId: "nope" }, false],
    ["a follow of another solution", { follows: "far" }, false],
    ["a missing follow", { follows: "nope" }, false],
    ["itself", { follows: "new" }, false],
    ["replacing a work session", { replaces: "a" }, false],
  ])("%s", async (_, fields, ok) => {
    const check = assertJournalLinks(entry("new", fields), null, read)
    if (ok) await expect(check).resolves.toBeUndefined()
    else await expect(check).rejects.toThrow()
  })

  it("leaves a pointer that did not change alone, however stale", async () => {
    const before = entry("new", { follows: "nope", solutionId: "old" })
    await expect(assertJournalLinks({ ...before }, before, read)).resolves.toBeUndefined()
  })
})

describe("replaceOptions", () => {
  it("offers the decisions that still stand, keeping the one this entry already replaced", () => {
    const all = [entry("old", { kind: "decision" }), entry("new", { kind: "decision", replaces: "old" }), entry("other", { kind: "decision" }), entry("work")]
    expect(replaceOptions(all, { solutionId: "s1", engagementId: null }, null).map((e) => e.id)).toEqual(["new", "other"])
    // Editing "new": its own target stays offered, and it can't replace itself.
    expect(replaceOptions(all, { solutionId: "s1", engagementId: null }, "new").map((e) => e.id)).toEqual(["old", "other"])
  })
})

describe("assertJournalLinks, on an entry already filed", () => {
  const stored = [entry("a", { kind: "decision" }), entry("b", { kind: "decision", follows: "a", replaces: "a" }), entry("c", { kind: "decision", follows: "b", replaces: "b" })]
  const read = { entry: async (id: string) => stored.find((e) => e.id === id) ?? null, engagement: async () => null, solution: async () => null }

  it.each(["follows", "replaces"] as const)("refuses a %s that would close a loop, at any distance", async (key) => {
    await expect(assertJournalLinks({ ...stored[0], [key]: "c" }, stored[0], read)).rejects.toThrow()
    await expect(assertJournalLinks({ ...stored[2], [key]: "a" }, stored[2], read)).resolves.toBeUndefined()
  })

  it("moves an entry already in a loop to another contract", async () => {
    const loop = [entry("x", { follows: "y" }), entry("y", { follows: "x" })]
    const moved = { ...loop[0], engagementId: "e1" }
    const reads = { ...read, entry: async (id: string) => loop.find((e) => e.id === id) ?? null, engagement: async () => ({ clientId: loop[0].clientId }) }
    await expect(assertJournalLinks(moved, loop[0], reads)).resolves.toBeUndefined()
  })
})
