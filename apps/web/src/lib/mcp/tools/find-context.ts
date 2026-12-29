/**
 * find_context's matching: words in; the clients, contracts, deals, solutions, calls, tasks and journal entries
 * that have one out, with their lines and what they are linked to.
 * Pure: records in, result out, no clock and no db.
 */
import { isoDate } from "@alter-ego/kernel/dates"

import { engagementLabel } from "@/lib/engagements"
import { currentDecision } from "@/lib/journal-threads"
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

/** A slice, without the half of a surrogate pair it may have left at an edge. */
const slice = (text: string, start: number, end: number) => text.slice(start, end).replace(/^[\uDC00-\uDFFF]|[\uD800-\uDBFF]$/g, "")

function firstLine(text: string): string {
  const line = text.trim().split("\n")[0]!.trim()
  return line.length > NAME_CHARS ? `${slice(line, 0, NAME_CHARS).trimEnd()}...` : line
}

function docsOf({ clients, engagements, opportunities, solutions, meetings, tasks, journal }: ContextRecords): Doc[] {
  // Asked only of the entries another one replaces: each answer reads the whole journal.
  const replaced = new Set(journal.map((e) => e.replaces))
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
      // The decision that stands today, however many took over in between.
      replacedBy: replaced.has(e.id) ? currentDecision(journal, e.id)?.id : undefined,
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
    // Plain ASCII needs no normalizing, and is nearly all of it.
    const out = char < "\x80" ? char.toLowerCase() : foldText(char)
    for (let k = 0; k < out.length; k++) at.push(i)
    folded += out
    i += char.length
  }
  return { folded, at }
}

/** A stretch of a text to show: the lines it is on, the matches in it, and which words they are. */
interface Excerpt {
  field: string
  text: string
  lineStart: number
  lineEnd: number
  from: number
  to: number
  words: Set<number>
}

/** A field's matches in reading order, those on the same lines and close enough to be shown together as one. */
function excerptsOf(field: string, raw: string, patterns: RegExp[]): Excerpt[] {
  // White space collapsed first, line ends kept: a run of it inside a phrase pushes nothing out of the cut.
  const text = raw.replace(/\s+/g, (space) => (space.includes("\n") ? "\n" : " "))
  const plain = foldText(text)
  if (!patterns.some((p) => plain.search(p) >= 0)) return []
  const { folded, at } = foldWithPlaces(text)
  const matches = patterns.flatMap((pattern, word) =>
    Array.from(folded.matchAll(pattern), (m) => ({ word, from: at[m.index]!, to: at[m.index + m[0].length] ?? text.length })),
  )
  const excerpts: Excerpt[] = []
  for (const { word, from, to } of matches.sort((a, b) => a.from - b.from)) {
    const lineStart = text.lastIndexOf("\n", from) + 1
    const newline = text.indexOf("\n", to)
    const lineEnd = newline < 0 ? text.length : newline
    const last = excerpts.at(-1)
    if (last && lineStart <= last.lineEnd && Math.max(last.to, to) - last.from <= LINE_CHARS) {
      last.to = Math.max(last.to, to)
      last.lineEnd = Math.max(last.lineEnd, lineEnd)
      last.words.add(word)
    } else excerpts.push({ field, text, lineStart, lineEnd, from, to, words: new Set([word]) })
  }
  return excerpts
}

/** The excerpt as shown: its lines, or the stretch of a long one around its words, "..." where cut. */
function cut({ text, lineStart, lineEnd, from, to }: Excerpt): string {
  const line = text.slice(lineStart, lineEnd)
  // Some text before the first word, less when the last one would not fit after it.
  const start = Math.max(0, Math.min(from - lineStart - NAME_CHARS, line.length - LINE_CHARS), to - lineStart - LINE_CHARS)
  const end = start + LINE_CHARS
  const piece = slice(line, start, end).replace(/\s+/g, " ").trim()
  return `${start > 0 ? "..." : ""}${piece}${end < line.length ? "..." : ""}`
}

/** The excerpts to show: each time the one with most words not shown yet, then most words, then reading order. */
function pick(excerpts: Excerpt[]): Excerpt[] {
  const left = [...excerpts]
  const shown = new Set<number>()
  const picked: Excerpt[] = []
  while (picked.length < MAX_LINES && left.length) {
    const unseen = (e: Excerpt) => [...e.words].filter((w) => !shown.has(w)).length
    let best = 0
    for (let i = 1; i < left.length; i++) {
      if ((unseen(left[i]!) - unseen(left[best]!) || left[i]!.words.size - left[best]!.words.size) > 0) best = i
    }
    const [next] = left.splice(best, 1)
    next!.words.forEach((w) => shown.add(w))
    picked.push(next!)
  }
  return picked
}

/** The words a record has, the excerpts that hold them, and whether its own name has one. */
function search(doc: Doc, patterns: RegExp[]) {
  const words = new Set<number>()
  const excerpts: Excerpt[] = []
  let named = false
  for (const [field, text] of doc.fields) {
    if (!text) continue
    const here = excerptsOf(field, text, patterns)
    for (const excerpt of here) excerpt.words.forEach((w) => words.add(w))
    named ||= here.length > 0 && (field === "name" || field === "title")
    excerpts.push(...here)
  }
  return { words, excerpts, named }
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
      // By rarity alone: a record with all of another's words and one more is above it anyway.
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
    matches: ranked.map(({ doc, words: has, excerpts }) => {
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
        lines: pick(excerpts).map((e) => ({ field: e.field, text: cut(e) })),
        ...(excerpts.length > MAX_LINES && { moreLines: excerpts.length - MAX_LINES }),
        ...linkedOf(doc),
      }
    }),
  }
}
