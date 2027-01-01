/**
 * What each database read returned and how long it took, off unless the browser says
 * `localStorage["read-log"] = "1"`: read at call time, so a running build needs no rebuild.
 * On, each read writes one console.debug line and lands in `readLog` (also `globalThis.readLog`,
 * which appears with the first logged read). Chrome shows debug lines only at the "Verbose" level.
 * Not logged: the reads inside a transaction. The re-read after a write may be answered from the
 * cache, so its line is not always a server read.
 */
export const readLog: { label: string; docs: number; ms: number }[] = []

function on() {
  try {
    return globalThis.localStorage?.getItem("read-log") === "1"
  } catch {
    return false // storage blocked by the browser
  }
}

/** The collection a Firestore reference or query reads; a string names itself. */
function labelOf(target: string | object): string {
  if (typeof target === "string") return target
  // ponytail: a query has no public path, so this reads the SDK's internal one; an SDK upgrade
  // that changes it prints "?". Upgrade path: col() tags the queries it starts.
  try {
    const { path, _query } = target as { path?: string; _query?: { path?: { canonicalString?: () => string } } }
    const parts = (path ?? _query?.path?.canonicalString?.() ?? "").split("/")
    // Collection and document ids alternate, so an even number of parts is a document.
    return parts[parts.length - (parts.length % 2 ? 1 : 2)] || "?"
  } catch {
    return "?" // a label must never fail a read that succeeded
  }
}

export function logged<T>(target: string | object, run: () => Promise<T>, size: (result: T) => number): Promise<T> {
  if (!on()) return run()
  const start = performance.now()
  const note = (docs: number) => {
    const entry = { label: labelOf(target), docs, ms: Math.round(performance.now() - start) }
    readLog.push(entry)
    Object.assign(globalThis, { readLog })
    console.debug(`[read] ${entry.label} ${entry.docs} docs ${entry.ms} ms`)
  }
  return run().then(
    (result) => {
      note(size(result))
      return result
    },
    (err) => {
      note(0)
      throw err
    },
  )
}
