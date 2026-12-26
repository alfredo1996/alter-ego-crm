/** Day by Day's pure half: a day holds the hours of each person, then every entry and call, latest first. */
import { describe, expect, it } from "vitest"

import { dayByDay, findDays, foldText, openingMonth, titleAndBody, type DayFilter } from "../day-by-day"

import type { Collaborator, JournalEntry, Meeting, Timecard } from "@/types"

const at = (n: number) => new Date(2026, 0, 1, 0, n)
const entry = (id: string, date: string, over: Partial<JournalEntry> = {}): JournalEntry => ({
  id, userId: "u1", solutionId: null, engagementId: "e1", clientId: "c1", kind: "work", date, time: null, follows: null,
  replaces: null, stepTitle: null, text: id, decisions: [], links: [], next: null, source: null, createdAt: at(1), updatedAt: at(1),
  ...over,
})
const call = (id: string, date: string, over: Partial<Meeting> = {}): Meeting => ({
  id, userId: "u1", clientId: "c1", engagementId: "e1", date, time: null, health: null, text: id, createdAt: at(1), updatedAt: at(1), ...over,
})
const card = (date: string, hours: number, collaboratorId: string | null = null, notes: string | null = null, engagementId = "e1"): Timecard => ({
  id: `${engagementId}_${date}_${collaboratorId}`, userId: "u1", engagementId, collaboratorId, date, hours, notes, createdAt: at(1), updatedAt: at(1),
})
const people = [{ id: "g", name: "Giulia" }, { id: "a", name: "Anna" }] as Collaborator[]

const INPUT = {
  engagementId: "e1",
  collaborators: people,
  timecards: [card("2026-12-09", 8, "g", "Stores"), card("2026-12-09", 4), card("2026-12-09", 2, "a"), card("2026-11-18", 8), card("2026-12-09", 8, null, null, "e2")],
  entries: [
    entry("untimed", "2026-12-09"),
    entry("later", "2026-12-09", { time: "15:00", kind: "event" }),
    entry("decision", "2026-12-09", { kind: "decision", createdAt: at(2) }),
    entry("november", "2026-11-18", { next: "review the Tree", decisions: ["Keep it"] }),
    entry("elsewhere", "2026-12-09", { engagementId: "e2" }),
  ],
  meetings: [call("status", "2026-12-09", { time: "10:00" }), call("other", "2026-12-09", { engagementId: null })],
}
const ids = (days: ReturnType<typeof dayByDay>) => days.map((d) => [d.date, d.hours.map((h) => `${h.who ?? "you"}:${h.hours}`).join(" "), d.items.map((i) => i.id).join(" ")])

describe("dayByDay", () => {
  it("puts two people, two entries and a call on their day, newest first, latest time first and untimed last", () => {
    expect(ids(dayByDay(INPUT))).toEqual([
      ["2026-12-09", "you:4 a:2 g:8", "later status decision untimed"],
      ["2026-11-18", "you:8", "november"],
    ])
  })

  it.each<[DayFilter, string, unknown[]]>([
    ["all", "", [["2026-12-09", "you:4 a:2 g:8", "later status decision untimed"], ["2026-11-18", "you:8", "november"]]],
    ["work", "", [["2026-12-09", "", "untimed"], ["2026-11-18", "", "november"]]],
    ["decisions", "", [["2026-12-09", "", "decision"], ["2026-11-18", "", "november"]]],
    ["calls", "", [["2026-12-09", "", "status"]]],
    ["events", "", [["2026-12-09", "", "later"]]],
    ["all", " TREE ", [["2026-11-18", "", "november"]]],
    ["all", "stores", [["2026-12-09", "g:8", ""]]],
    ["work", "keep it", [["2026-11-18", "", "november"]]],
    ["calls", "tree", []],
  ])("%s with “%s” looks in every month", (filter, query, expected) => {
    expect(ids(findDays(dayByDay(INPUT), filter, query))).toEqual(expected)
  })
})

describe("openingMonth", () => {
  const months = ["2026-10", "2026-11", "2026-12", "2027-01"]
  it.each<[string, string[], string, string]>([
    ["the current month with something in it", ["2026-11", "2026-12"], "2026-12", "2026-12"],
    ["the last past one when this month is empty", ["2026-10", "2026-11", "2027-01"], "2026-12", "2026-11"],
    ["the first to come when nothing is past", ["2027-01"], "2026-12", "2027-01"],
    ["this month when nothing is logged", [], "2026-12", "2026-12"],
    ["the first month of a contract not started", [], "2026-08", "2026-10"],
    ["the last month of an ended one", [], "2027-05", "2027-01"],
  ])("opens on %s", (_, content, current, expected) => {
    expect(openingMonth(content, months, current)).toBe(expected)
  })
})

describe("titleAndBody and foldText", () => {
  it("cuts a title at a space near the limit, and at the limit when the last space is far back", () => {
    expect(titleAndBody(`See https://example.com/${"a".repeat(200)}`).title).toBe(`See https://example.com/${"a".repeat(96)}…`)
    expect(titleAndBody(`${"word ".repeat(30)}end`).title).toBe(`${"word ".repeat(23)}word…`)
    expect(titleAndBody("Title\n\nBody")).toEqual({ title: "Title", body: "Body" })
  })

  it.each<[string, string, string | null]>([
    ["a short text", "One\nTwo", null],
    ["a short list past four lines", "Next week\n- one\n- two\n- three\n- four\n- five", "Next week\n- one\n- two\n- three…"],
    ["one long line", "word ".repeat(50).trim(), `${"word ".repeat(37)}word…`],
    ["long lines past four", `${"word ".repeat(50)}\nb\nc\nd\ne`, `${"word ".repeat(37)}word…`],
  ])("folds %s", (_, body, folded) => {
    expect(foldText(body)).toBe(folded)
  })
})
