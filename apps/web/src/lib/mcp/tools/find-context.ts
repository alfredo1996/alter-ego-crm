/**
 * find_context's matching: words in, every record that has one out, with its lines and what it is linked to.
 * Pure: records in, result out, no clock and no db.
 */
import { isoDate } from "@alter-ego/kernel/dates"

import { engagementLabel } from "@/lib/engagements"
import { replacementOf } from "@/lib/journal-threads"
import { ToolInputError, foldText } from "@/lib/mcp/tools/helpers"
import { STAGE_LABELS } from "@/lib/opportunities"
import { taskClientId } from "@/lib/tasks"

import type { Client, Engagement, JournalEntry, Meeting, Opportunity, Solution, Task } from "@/types/crm"

export interface ContextRecords {
  clients: Client[]
  engagements: Engagement[]
  opportunities: Opportunity[]
  solutions: Solution[]
  meetings: Meeting[]
  tasks: Task[]
  journal: JournalEntry[]
}

export const CONTEXT_KINDS = ["client", "contract", "deal", "solution", "call", "task", "journal"] as const
export type ContextKind = (typeof CONTEXT_KINDS)[number]

const LINE_CHARS = 240
const NAME_CHARS = 80
const MAX_LINES = 3
const MAX_LINKED = 10

/** A record one step from a match: not a match itself. */
export interface Linked {
  kind: ContextKind
  id: string
  name: string
  state?: string
  replacedBy?: string
}

/** A record as the search sees it: what names it, what is searched, what it points at. */
interface Doc {
  kind: ContextKind
  id: string
  name: string
  clientId: string | null
  date?: string
  state?: string
  replacedBy?: string
  fields: [field: string, text: string | null | undefined][]
}

const keyOf = (kind: ContextKind, id: string) => `${kind}:${id}`

function firstLine(text: string): string {
  const line = text.trim().split("\n")[0]!.trim()
  return line.length > NAME_CHARS ? `${line.slice(0, NAME_CHARS).trimEnd()}...` : line
}

function docsOf({ clients, engagements, opportunities, solutions, meetings, tasks, journal }: ContextRecords): Doc[] {
  return [
    ...clients.map((c): Doc => ({
      kind: "client", id: c.id, name: c.name, clientId: c.id, state: c.isActive ? undefined : "archived",
      fields: [["name", c.name], ["contact name", c.contactName], ["email", c.email], ["VAT number", c.vatNumber], ["notes", c.notes]],
    })),
    ...engagements.map((e): Doc => ({
      kind: "contract", id: e.id, name: engagementLabel(e), clientId: e.clientId, state: e.isActive ? undefined : "closed",
      // The contract's own name only: the label made up from the rate is not text anyone wrote.
      fields: [["name", e.name], ["notes", e.notes], ...(e.amendments ?? []).map((a): Doc["fields"][number] => ["amendment note", a.note])],
    })),
    ...opportunities.map((o): Doc => ({
      kind: "deal", id: o.id, name: o.title, clientId: o.clientId, state: STAGE_LABELS[o.stage],
      fields: [["title", o.title], ["notes", o.notes], ["next action note", o.nextActionNote], ["lost reason", o.lostReason]],
    })),
    ...solutions.map((s): Doc => ({
      kind: "solution", id: s.id, name: s.name, clientId: s.clientId, state: s.status,
      fields: [
        ["name", s.name], ["domain", s.domain], ["target", s.target], ["stack", s.stack.join(", ")],
        ...Object.entries(s.sections),
        ...s.steps.flatMap((step, i): Doc["fields"] => [
          [`step ${i + 1} title`, step.title], [`step ${i + 1} goal`, step.goal], [`step ${i + 1} outcome`, step.outcome],
        ]),
        ...s.entities.flatMap((x): Doc["fields"] => [["entity name", x.name], ["entity source", x.source], ["entity notes", x.notes]]),
        ...s.relations.map((r): Doc["fields"][number] => ["relation", `${r.from} ${r.type} ${r.to}`]),
      ],
    })),
    ...meetings.map((m): Doc => ({
      kind: "call", id: m.id, name: firstLine(m.text), clientId: m.clientId, date: m.date, fields: [["text", m.text]],
    })),
    ...tasks.map((t): Doc => ({
      kind: "task", id: t.id, name: t.title, clientId: taskClientId(t, engagements),
      date: t.dueDate ? isoDate(t.dueDate) : undefined, state: t.isDone ? "done" : undefined,
      fields: [["title", t.title], ["notes", t.notes], ["labels", t.labels.join(", ")]],
    })),
    ...journal.map((e): Doc => ({
      kind: "journal", id: e.id, name: firstLine(e.text), clientId: e.clientId, date: e.date, state: e.kind,
      replacedBy: replacementOf(journal, e.id)?.id,
      fields: [
        ["text", e.text], ...e.decisions.map((d): Doc["fields"][number] => ["decision", d]),
        ...e.links.map((l): Doc["fields"][number] => ["link", l]), ["next step", e.next], ["source", e.source], ["step title", e.stepTitle],
      ],
    })),
  ]
}

/**
 * One step away, by stored id: clients, contracts, deals and solutions point at each other both ways (never
 * back at the client, which every match already names); calls, tasks and entries only point out.
 */
function linksOf({ engagements, opportunities, solutions, meetings, tasks, journal }: ContextRecords): Map<string, Set<string>> {
  const links = new Map<string, Set<string>>()
  const add = (from: string, to: string) => void links.set(from, (links.get(from) ?? new Set<string>()).add(to))
  const both = (a: string, b: string) => {
    add(a, b)
    add(b, a)
  }
  for (const e of engagements) {
    add(keyOf("client", e.clientId), keyOf("contract", e.id))
    if (e.opportunityId) both(keyOf("contract", e.id), keyOf("deal", e.opportunityId))
  }
  for (const o of opportunities) {
    add(keyOf("client", o.clientId), keyOf("deal", o.id))
    if (o.engagementId) both(keyOf("deal", o.id), keyOf("contract", o.engagementId))
  }
  for (const s of solutions) {
    add(keyOf("client", s.clientId), keyOf("solution", s.id))
    if (s.engagementId) both(keyOf("solution", s.id), keyOf("contract", s.engagementId))
    for (const { paidBy } of s.steps) {
      if (paidBy) both(keyOf("solution", s.id), keyOf(paidBy.type === "contract" ? "contract" : "deal", paidBy.id))
    }
  }
  for (const m of meetings) if (m.engagementId) add(keyOf("call", m.id), keyOf("contract", m.engagementId))
  for (const t of tasks) if (t.engagementId) add(keyOf("task", t.id), keyOf("contract", t.engagementId))
  for (const e of journal) {
    const from = keyOf("journal", e.id)
    if (e.engagementId) add(from, keyOf("contract", e.engagementId))
    if (e.solutionId) add(from, keyOf("solution", e.solutionId))
    if (e.follows) add(from, keyOf("journal", e.follows))
    if (e.replaces) add(from, keyOf("journal", e.replaces))
  }
  return links
}

/** The word as a pattern over folded text: literal, at the start of a word; a short one only whole. */
function patternOf(folded: string): RegExp {
  const boundary = "[\\p{L}\\p{N}]"
  const body = folded.split(" ").map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("\\s+")
  const start = /^[\p{L}\p{N}]/u.test(folded) ? `(?<!${boundary})` : ""
  return new RegExp(`${start}${body}${folded.length <= 3 ? `(?!${boundary})` : ""}`, "gu")
}

/** The folded text, and for each of its characters where it came from: folding changes lengths. */
function foldWithPlaces(text: string) {
  let folded = ""
  const at: number[] = []
  let i = 0
  for (const char of text) {
    const out = foldText(char)
    for (let k = 0; k < out.length; k++) at.push(i)
    folded += out
    i += char.length
  }
  return { folded, at }
}

/** The stretch of a long line around the word that starts at `from`, "..." where cut. */
function cut(line: string, from: number): string {
  const start = Math.max(0, Math.min(from - NAME_CHARS, line.length - LINE_CHARS))
  const end = start + LINE_CHARS
  // Never half a surrogate pair at an edge.
  const piece = line.slice(start, end).replace(/^[\uDC00-\uDFFF]|[\uD800-\uDBFF]$/g, "").replace(/\s+/g, " ").trim()
  return `${start > 0 ? "..." : ""}${piece}${end < line.length ? "..." : ""}`
}

/** The words a record has, the lines they are on (most words first, then reading order), and whether its name has one. */
function search(doc: Doc, patterns: RegExp[]) {
  const words = new Set<number>()
  const lines: { field: string; line: string; from: number; words: Set<number> }[] = []
  let named = false
  for (const [field, text] of doc.fields) {
    if (!text || !patterns.some((p) => foldText(text).search(p) >= 0)) continue
    const { folded, at } = foldWithPlaces(text)
    const here = new Map<string, (typeof lines)[number] & { start: number }>()
    patterns.forEach((pattern, word) => {
      for (const match of folded.matchAll(pattern)) {
        const first = at[match.index]!
        const after = at[match.index + match[0].length] ?? text.length
        const start = text.lastIndexOf("\n", first) + 1
        const newline = text.indexOf("\n", after)
        const end = newline < 0 ? text.length : newline
        const key = `${start}:${end}`
        const line = here.get(key) ?? { field, line: text.slice(start, end), start, from: first - start, words: new Set<number>() }
        line.from = Math.min(line.from, first - start)
        line.words.add(word)
        here.set(key, line)
        words.add(word)
        named ||= field === "name" || field === "title"
      }
    })
    lines.push(...[...here.values()].sort((a, b) => a.start - b.start))
  }
  // A stable sort: equal lines stay in reading order.
  lines.sort((a, b) => b.words.size - a.words.size)
  return { words, lines, named }
}

export function findContext(records: ContextRecords, input: { words: string[]; clientId?: string }) {
  const typed = new Map<string, string>()
  for (const word of input.words) {
    const folded = foldText(word).replace(/\s+/g, " ").trim()
    if (folded && !typed.has(folded)) typed.set(folded, word.trim())
  }
  if (!typed.size) throw new ToolInputError("Pass at least one word to look for.")
  const words = [...typed.values()]
  const patterns = [...typed.keys()].map(patternOf)

  const all = docsOf(records)
  const byKey = new Map(all.map((d) => [keyOf(d.kind, d.id), d]))
  const links = linksOf(records)
  const clientNames = new Map(records.clients.map((c) => [c.id, c.name]))
  const docs = input.clientId ? all.filter((d) => d.clientId === input.clientId) : all

  const hits = docs.map((doc) => ({ doc, ...search(doc, patterns) })).filter((h) => h.words.size)
  const having = patterns.map((_, i) => hits.filter((h) => h.words.has(i)).length)
  const rarity = (has: Set<number>) => [...has].reduce((sum, i) => sum + Math.log(1 + docs.length / having[i]!), 0)
  const ranked = hits.map((h) => ({ ...h, rarity: rarity(h.words) }))
  ranked.sort(
    (a, b) =>
      b.words.size - a.words.size ||
      // The same words add up in another order to another last digit.
      (Math.abs(b.rarity - a.rarity) > 1e-9 ? b.rarity - a.rarity : 0) ||
      Number(b.named) - Number(a.named) ||
      (b.doc.date ?? "").localeCompare(a.doc.date ?? "") ||
      a.doc.name.localeCompare(b.doc.name) ||
      a.doc.id.localeCompare(b.doc.id),
  )

  const stateOf = (d: Doc) => ({ ...(d.state && { state: d.state }), ...(d.replacedBy && { replacedBy: d.replacedBy }) })
  const linkedOf = (doc: Doc): { linked?: Linked[]; moreLinked?: number } => {
    const self = keyOf(doc.kind, doc.id)
    const found = [...(links.get(self) ?? [])]
      .flatMap((key) => (key !== self && byKey.get(key)) || [])
      // Kept to one client, another's record is not named either.
      .filter((d) => !input.clientId || d.clientId === input.clientId)
      .sort((a, b) => CONTEXT_KINDS.indexOf(a.kind) - CONTEXT_KINDS.indexOf(b.kind) || a.name.localeCompare(b.name) || a.id.localeCompare(b.id))
    if (!found.length) return {}
    return {
      linked: found.slice(0, MAX_LINKED).map((d) => ({ kind: d.kind, id: d.id, name: d.name, ...stateOf(d) })),
      ...(found.length > MAX_LINKED && { moreLinked: found.length - MAX_LINKED }),
    }
  }

  const count = (list: { kind: ContextKind }[]) =>
    Object.fromEntries(CONTEXT_KINDS.map((kind) => [kind, list.filter((d) => d.kind === kind).length])) as Record<ContextKind, number>

  return {
    words,
    missing: words.filter((_, i) => !having[i]),
    searched: count(docs),
    found: Object.fromEntries(Object.entries(count(hits.map((h) => h.doc))).filter(([, n]) => n)) as Partial<Record<ContextKind, number>>,
    matches: ranked.map(({ doc, words: has, lines }) => {
      const client = doc.clientId ? (clientNames.get(doc.clientId) ?? null) : null
      return {
        kind: doc.kind,
        id: doc.id,
        name: doc.name,
        client,
        clientId: client === null ? null : doc.clientId,
        ...(doc.date && { date: doc.date }),
        ...stateOf(doc),
        words: words.filter((_, i) => has.has(i)),
        lines: lines.slice(0, MAX_LINES).map((l) => ({ field: l.field, text: cut(l.line, l.from) })),
        ...(lines.length > MAX_LINES && { moreLines: lines.length - MAX_LINES }),
        ...linkedOf(doc),
      }
    }),
  }
}
