/**
 * The pure half of a contract's Day by Day: its hours, journal entries and calls, grouped by day.
 * Newest day first; in a day the hours of each person, then every entry and call, latest time first
 * and the ones without a time last, as in a solution's journal. Threads and replaced decisions are
 * lib/journal-threads, which needs the whole journal: only the grouping is narrowed to the contract.
 */
import type { Collaborator, JournalEntry, Meeting, Timecard } from "@/types"

export const DAY_FILTERS = ["all", "work", "decisions", "calls", "events"] as const
export type DayFilter = (typeof DAY_FILTERS)[number]

export type DayItem =
  | { type: "entry"; id: string; entry: JournalEntry; time: string | null; at: number }
  | { type: "call"; id: string; meeting: Meeting; time: string | null; at: number }

/** `who` null = the owner. */
export type DayHours = { who: string | null; hours: number; note: string | null }

export type Day = { date: string; hours: DayHours[]; items: DayItem[] }

export function dayByDay({ engagementId, entries, meetings, timecards, collaborators }: {
  engagementId: string
  entries: JournalEntry[]
  meetings: Meeting[]
  timecards: Timecard[]
  collaborators: Pick<Collaborator, "id" | "name">[]
}): Day[] {
  const days = new Map<string, Day>()
  const on = (date: string) => days.get(date) ?? days.set(date, { date, hours: [], items: [] }).get(date)!
  for (const t of timecards) {
    if (t.engagementId === engagementId) on(t.date).hours.push({ who: t.collaboratorId ?? null, hours: t.hours, note: t.notes })
  }
  for (const entry of entries) {
    if (entry.engagementId === engagementId) on(entry.date).items.push({ type: "entry", id: entry.id, entry, time: entry.time, at: entry.createdAt.getTime() })
  }
  for (const meeting of meetings) {
    if (meeting.engagementId === engagementId) on(meeting.date).items.push({ type: "call", id: meeting.id, meeting, time: meeting.time, at: meeting.createdAt.getTime() })
  }
  // The owner first (no name sorts before every name), then by name.
  const name = new Map<string | null, string>(collaborators.map((c) => [c.id, c.name]))
  for (const day of days.values()) {
    day.hours.sort((a, b) => Number(a.who !== null) - Number(b.who !== null) || (name.get(a.who) ?? "").localeCompare(name.get(b.who) ?? ""))
    day.items.sort((a, b) => (b.time ?? "").localeCompare(a.time ?? "") || b.at - a.at)
  }
  return [...days.values()].sort((a, b) => b.date.localeCompare(a.date))
}

const textOf = (i: DayItem) =>
  i.type === "call" ? i.meeting.text : [i.entry.text, i.entry.next ?? "", ...i.entry.decisions, ...i.entry.links, i.entry.source ?? ""].join("\n")

const isKind = (i: DayItem, filter: DayFilter): boolean => {
  if (filter === "all") return true
  if (i.type === "call") return filter === "calls"
  if (filter === "decisions") return i.entry.kind === "decision" || i.entry.decisions.length > 0
  return (filter === "work" && i.entry.kind === "work") || (filter === "events" && i.entry.kind === "event")
}

/**
 * What a filter and a search keep, over every day. Narrowed, a day's hours are left out: they are
 * of no kind, and are found only by the words of their note.
 */
export function findDays(days: Day[], filter: DayFilter, query: string): Day[] {
  const words = query.trim().toLocaleLowerCase()
  if (!words && filter === "all") return days
  const has = (text: string) => text.toLocaleLowerCase().includes(words)
  return days.flatMap((d) => {
    const hours = words && filter === "all" ? d.hours.filter((h) => has(h.note ?? "")) : []
    const items = d.items.filter((i) => isKind(i, filter) && has(textOf(i)))
    return hours.length || items.length ? [{ date: d.date, hours, items }] : []
  })
}

/** A first line longer than this is not a title: it is cut, and the whole text follows. */
const TITLE_MAX = 120
/** Past this many characters a text is folded to its first FOLD, and past this many lines to those. */
const LONG = 200
const LONG_LINES = 4
const FOLD = 190

/** At the last space near the limit; a long link would otherwise leave one short word. */
const cut = (text: string, at: number) => {
  const space = text.lastIndexOf(" ", at)
  return `${text.slice(0, space > at * 0.6 ? space : at)}…`
}

export function titleAndBody(text: string): { title: string; body: string } {
  const [first, ...rest] = text.split("\n")
  return first.length > TITLE_MAX ? { title: cut(first, TITLE_MAX), body: text } : { title: first, body: rest.join("\n").trim() }
}

/** What shows of a long text until it is opened; null when the whole of it fits. */
export function foldText(body: string): string | null {
  const lines = body.split("\n")
  const head = lines.slice(0, LONG_LINES).join("\n").trimEnd()
  if (head.length > LONG) return cut(head, FOLD)
  return lines.length > LONG_LINES ? `${head}…` : null
}

/**
 * The month shown, "YYYY-MM", and the months there are: the contract's and any other with something in
 * it. The one asked for in the address when it is one of them, else the one the page opens on.
 */
export function shownMonth(asked: string | null, days: Day[], figures: { months: { yearMonth: string }[]; currentMonth: string }) {
  const content = [...new Set(days.map((d) => d.date.slice(0, 7)))]
  const months = [...new Set([...figures.months.map((m) => m.yearMonth), ...content])].sort()
  return { months, month: asked && months.includes(asked) ? asked : openingMonth(content, months, figures.currentMonth) }
}

/**
 * The month the page opens on, "YYYY-MM": this one when something is in it, else the last one before
 * it with something, else the first one to come. With nothing logged, this month, kept inside the
 * contract's `months`.
 */
export function openingMonth(content: string[], months: string[], currentMonth: string): string {
  const sorted = [...content].sort()
  const found = sorted.filter((m) => m <= currentMonth).at(-1) ?? sorted[0]
  if (found) return found
  if (months.includes(currentMonth)) return currentMonth
  return (currentMonth < months[0] ? months[0] : months.at(-1)) ?? currentMonth
}
