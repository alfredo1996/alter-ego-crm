import type { JournalEntry } from "@/types"

// An entry stores only the one it continues (follows) and, on a decision, the one it takes over from
// (replaces). Everything else is computed here, for the page, the solution and the connector. A
// pointer to a missing entry, or a cycle, is never followed twice: the thread just starts there.

/** Where an entry lives: its contract, its solution, or both. */
export type JournalHome = Pick<JournalEntry, "engagementId" | "solutionId">

/** Whether two entries share a contract or a solution: the only ones that may point at each other. */
export const sharesHome = (a: JournalHome, b: JournalHome): boolean =>
  (!!a.engagementId && a.engagementId === b.engagementId) || (!!a.solutionId && a.solutionId === b.solutionId)

/** Ascending: the day, then the hour (none reads as the start of the day), then the order of writing. */
export const byMoment = (a: JournalEntry, b: JournalEntry): number =>
  a.date.localeCompare(b.date) || (a.time ?? "").localeCompare(b.time ?? "") || a.createdAt.getTime() - b.createdAt.getTime()

/** The entry this one continues; null when it names none, itself, or one that is gone. */
export function previousEntry(entries: JournalEntry[], entry: JournalEntry): JournalEntry | null {
  return entries.find((e) => e.id === entry.follows && e.id !== entry.id) ?? null
}

export type ThreadState = "open" | "pickedUp" | "closed"

/** Picked up once something follows it; else open while it leaves a next step, closed when it leaves none. */
export function threadState(entries: JournalEntry[], entry: JournalEntry): ThreadState {
  if (entries.some((e) => e.follows === entry.id && e.id !== entry.id)) return "pickedUp"
  return entry.next ? "open" : "closed"
}

/** Calendar days from the entry's date to today, both "YYYY-MM-DD". */
export const daysWaiting = (date: string, today: string): number => Math.max(0, Math.round((Date.parse(today) - Date.parse(date)) / 86_400_000))

/** The entries still waiting on their next step, the longest waiting first. */
export function openThreads(entries: JournalEntry[], today: string): { entry: JournalEntry; days: number }[] {
  return entries
    .filter((e) => threadState(entries, e) === "open")
    .sort(byMoment)
    .map((entry) => ({ entry, days: daysWaiting(entry.date, today) }))
}

/** The decision that took over from this one; null while it stands. */
export function replacementOf(entries: JournalEntry[], id: string): JournalEntry | null {
  // The latest, should two ever name the same one: the answer must not depend on the order read.
  return entries.filter((e) => e.replaces === id && e.id !== id).sort(byMoment).at(-1) ?? null
}

/** The decision that stands today in the line this one belongs to. */
export function currentDecision(entries: JournalEntry[], id: string): JournalEntry | null {
  const seen = new Set<string>()
  let current = entries.find((e) => e.id === id) ?? null
  while (current && !seen.has(current.id)) {
    seen.add(current.id)
    const next = replacementOf(entries, current.id)
    if (!next || seen.has(next.id)) break
    current = next
  }
  return current
}

/** What an entry may continue or replace: the others of its contract or solution, without the ones that come after it by `key`. */
export function linkOptions(entries: JournalEntry[], home: JournalHome, selfId: string | null, key: "follows" | "replaces" = "follows"): JournalEntry[] {
  const after = new Set(selfId ? [selfId] : [])
  for (let grew = after.size > 0; grew; ) {
    grew = false
    for (const e of entries) {
      if (e[key] && after.has(e[key]) && !after.has(e.id)) {
        after.add(e.id)
        grew = true
      }
    }
  }
  return entries.filter((e) => !after.has(e.id) && sharesHome(e, home))
}

/** What a decision may take over from: the decisions linkOptions offers that no other entry has replaced already. */
export function replaceOptions(entries: JournalEntry[], home: JournalHome, selfId: string | null): JournalEntry[] {
  const others = entries.filter((e) => e.id !== selfId)
  return linkOptions(entries, home, selfId, "replaces").filter((e) => e.kind === "decision" && !replacementOf(others, e.id))
}

/**
 * What a form offers for Continues or Replaces, newest first: linkOptions, or replaceOptions. What an edited
 * entry already points at stays offered, wherever that entry is now, until its contract changes: the adapters
 * then check the pointer again.
 */
export function pointerOptions(entries: JournalEntry[], home: JournalHome, editing: JournalEntry | null, key: "follows" | "replaces"): JournalEntry[] {
  const selfId = editing?.id ?? null
  const kept = editing && home.engagementId === editing.engagementId ? editing[key] : null
  const near = new Set((key === "follows" ? linkOptions : replaceOptions)(entries, home, selfId).map((e) => e.id))
  return entries.filter((e) => e.id !== selfId && (near.has(e.id) || e.id === kept)).sort((a, b) => byMoment(b, a))
}

export type JournalChange = Partial<Pick<JournalEntry, "engagementId" | "solutionId" | "clientId" | "follows" | "replaces">>

/**
 * The writes of a delete or a move: `change` says what happens to each entry. A survivor that points at
 * a deleted entry is pointed at the one before it (at what that one had replaced), in the same list.
 */
export function journalCascade(
  entries: JournalEntry[],
  change: (e: JournalEntry, byId: ReadonlyMap<string, JournalEntry>) => "delete" | JournalChange | null,
): { deletes: string[]; updates: { id: string; fields: JournalChange }[] } {
  const byId = new Map(entries.map((e) => [e.id, e]))
  const changes = entries.map((e) => [e, change(e, byId)] as const)
  const gone = new Set(changes.filter(([, c]) => c === "delete").map(([e]) => e.id))
  const survivor = (from: string, key: "follows" | "replaces"): string | null => {
    const seen = new Set<string>()
    let id: string | null = from
    while (id && gone.has(id) && !seen.has(id)) {
      seen.add(id)
      id = byId.get(id)?.[key] ?? null
    }
    return id && !gone.has(id) ? id : null
  }
  const updates = changes.flatMap(([e, c]) => {
    if (c === "delete") return []
    const fields: JournalChange = { ...c }
    for (const key of ["follows", "replaces"] as const) {
      const target = e[key]
      if (!target || !gone.has(target)) continue
      const to = survivor(target, key)
      fields[key] = to === e.id ? null : to
    }
    return Object.keys(fields).length ? [{ id: e.id, fields }] : []
  })
  return { deletes: [...gone], updates }
}

/**
 * A contract moving to another client with its solutions (`moving`): their entries go along. An entry
 * that also names what stays lets go of it, and no pointer is left across the two clients.
 */
export function journalMove(engagementId: string, moving: ReadonlySet<string>, clientId: string): Parameters<typeof journalCascade>[1] {
  const onContract = (e: JournalEntry) => e.engagementId === engagementId
  const onSolution = (e: JournalEntry) => !!e.solutionId && moving.has(e.solutionId)
  const clientAfter = (e: JournalEntry) => (onContract(e) || onSolution(e) ? clientId : e.clientId)
  return (e, byId) => {
    const fields: JournalChange = {}
    // Filtered on the stored client: the edit form sends clientId on every save.
    if (clientAfter(e) !== e.clientId) {
      fields.clientId = clientId
      if (e.solutionId && !onSolution(e)) fields.solutionId = null
      if (e.engagementId && !onContract(e)) fields.engagementId = null
    }
    for (const key of ["follows", "replaces"] as const) {
      const target = e[key] ? byId.get(e[key]) : undefined
      if (target && clientAfter(target) !== clientAfter(e)) fields[key] = null
    }
    return Object.keys(fields).length ? fields : null
  }
}

/**
 * The pointer checks the rules cannot afford, run by every adapter before a write: a contract or a
 * solution newly named is the client's, and a newly named entry exists where this one lives (and is a
 * decision, when replaced), and that chain never comes back round: no entry continues or replaces one that
 * already continues or replaces it. Only what changes is checked, so an old dangling pointer blocks no edit.
 */
export async function assertJournalLinks(
  entry: JournalHome & Pick<JournalEntry, "id" | "clientId" | "follows" | "replaces">,
  before: (JournalHome & Pick<JournalEntry, "follows" | "replaces">) | null,
  read: {
    entry: (id: string) => Promise<JournalEntry | null>
    engagement: (id: string) => Promise<{ clientId: string } | null>
    solution: (id: string) => Promise<{ clientId: string } | null>
  },
): Promise<void> {
  const changed = (key: keyof NonNullable<typeof before>) => !!entry[key] && entry[key] !== before?.[key]
  if (changed("engagementId") && (await read.engagement(entry.engagementId!))?.clientId !== entry.clientId) {
    throw new Error("That contract is not one of this client's")
  }
  if (changed("solutionId") && (await read.solution(entry.solutionId!))?.clientId !== entry.clientId) {
    throw new Error("That solution is not one of this client's")
  }
  const moved = !!before && (entry.engagementId !== before.engagementId || entry.solutionId !== before.solutionId)
  for (const key of ["follows", "replaces"] as const) {
    const id = entry[key]
    if (!id || (!moved && !changed(key))) continue
    const target = await read.entry(id)
    if (!target || target.id === entry.id || !sharesHome(target, entry) || (key === "replaces" && target.kind !== "decision")) {
      throw new Error(key === "follows" ? "That entry can't be continued from here" : "That decision can't be replaced from here")
    }
    // Only an entry already filed can be pointed back at. ponytail: one read a link; threads are short.
    const seen = new Set<string>()
    // Only a new pointer can close one: an entry already in a loop can still move.
    for (let at: JournalEntry | null = before && changed(key) ? target : null; at && !seen.has(at.id); ) {
      seen.add(at.id)
      const up: string | null = at[key]
      if (up === entry.id) throw new Error(key === "follows" ? "That entry already continues this one" : "That decision already replaces this one")
      at = up ? await read.entry(up) : null
    }
  }
}
