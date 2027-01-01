/** The same value as a form would write it: dates by time, arrays and plain objects by content, undefined as a missing key. */
export function same(a: unknown, b: unknown): boolean {
  if (a === b) return true
  if (a instanceof Date || b instanceof Date) return a instanceof Date && b instanceof Date && a.getTime() === b.getTime()
  if (typeof a !== "object" || typeof b !== "object" || a === null || b === null) return false
  const [x, y] = [a as Record<string, unknown>, b as Record<string, unknown>]
  return Object.keys({ ...x, ...y }).every((k) => same(x[k], y[k]))
}

/**
 * What an edit form writes: the keys of `after` that differ from `before`, so a field the user left
 * alone never overwrites what someone else wrote meanwhile. Run one mapping twice, on the values the
 * form OPENED with and on the values at save, and pass both here. `groups` lists keys that are only
 * valid together: one changed key brings its whole group.
 */
export function onlyChanged<T extends object>(before: T, after: T, groups: readonly (readonly (keyof T)[])[] = []): Partial<T> {
  const keys = Object.keys(after) as (keyof T)[]
  const changed = new Set(keys.filter((k) => !same(before[k], after[k])))
  const send = new Set(changed)
  for (const group of groups) if (group.some((k) => changed.has(k))) group.forEach((k) => send.add(k))
  return Object.fromEntries(keys.filter((k) => send.has(k)).map((k) => [k, after[k]])) as Partial<T>
}

/**
 * A list that is stored whole, saved without losing what someone else added meanwhile: the edit from
 * `before` (the list the form opened with) to `after` (the list at save) is applied to `stored`. Items
 * removed go, items added or changed are put in, everything else stays as stored, in stored order.
 * `keyOf` names an item; two items with one name are one item.
 */
export function laidOver<T>(before: readonly T[], after: readonly T[], stored: readonly T[], keyOf: (item: T) => string): T[] {
  const byKey = (list: readonly T[]) => new Map(list.map((item) => [keyOf(item), item]))
  const was = byKey(before)
  const is = byKey(after)
  const put = new Map([...is].filter(([key, item]) => !was.has(key) || !same(was.get(key), item)))
  const kept = stored.filter((item) => is.has(keyOf(item)) || !was.has(keyOf(item))).map((item) => put.get(keyOf(item)) ?? item)
  const have = new Set(kept.map(keyOf))
  return [...kept, ...[...put].filter(([key]) => !have.has(key)).map(([, item]) => item)]
}
