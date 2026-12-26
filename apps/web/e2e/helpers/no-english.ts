import financeIt from "../../../../packages/modules/finance/src/messages/it.json" with { type: "json" }
import it from "../../src/messages/it.json" with { type: "json" }

import type { Page } from "@playwright/test"

/**
 * The no-English scan the Consulting specs share (language-consulting.spec.ts): the text of the page that is neither
 * Italian from the app's catalog nor a number, a date, a quantity or the brand. The same idea as language-rent.spec.ts
 * and language-accounting.spec.ts, which keep their own copies and read the rent package's catalog too.
 */
type Catalog = { [key: string]: string | Catalog }
const values = (c: Catalog): string[] => Object.values(c).flatMap((v) => (typeof v === "string" ? [v] : values(v)))

/** Every text node of the page, and the words its elements carry in their attributes. Runs in the page. */
function textRuns(chartText?: string): string[] {
  const runs: string[] = []
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT)
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    if (["SCRIPT", "STYLE"].includes(node.parentElement?.tagName ?? "")) continue
    const text = node.textContent?.replace(/\s+/g, " ").trim()
    if (text && !(chartText && node.parentElement?.closest("svg") && new RegExp(chartText).test(text))) runs.push(text)
  }
  for (const el of document.body.querySelectorAll("*")) {
    for (const attr of ["aria-label", "placeholder", "title", "alt"]) {
      const value = el.getAttribute(attr)?.trim()
      if (value) runs.push(value)
    }
  }
  return runs
}

/** A catalog message as a pattern: its {placeholders} match anything. */
function pattern(message: string): RegExp {
  let out = ""
  for (let i = 0, depth = 0; i < message.length; i++) {
    const ch = message[i]
    if (ch === "{") depth++
    else if (ch === "}") {
      depth--
      if (depth === 0) out += ".*"
    } else if (depth === 0) out += ch.replace(/[.*+?^$()|[\]\\]/g, "\\$&")
  }
  // A literal and a placeholder are told apart by their space: "Da {month}" must not match "Daily rate", "{n} ore" not "Show more".
  return new RegExp(`^${out.replace(/\s+/g, "\\s+")}$`)
}

const closing = (s: string, open: number): number => {
  for (let i = open, depth = 0; i < s.length; i++) {
    if (s[i] === "{") depth++
    else if (s[i] === "}" && --depth === 0) return i
  }
  return s.length - 1
}

/**
 * A message with its ICU plural and select branches written out, one flat message per branch ("#" a placeholder).
 * Left whole, "{n, plural, one {# deal} other {# deals}}" reads as one placeholder and its pattern matches any text
 * at all, so English left on a screen would pass the scan.
 */
function flatten(message: string): string[] {
  const start = message.indexOf("{")
  if (start < 0) return [message]
  const end = closing(message, start)
  const head = message.slice(0, start)
  const tail = message.slice(end + 1)
  const kind = /^\{[^,{}]+,\s*(?:plural|select|selectordinal),/.exec(message.slice(start))
  if (!kind) return flatten(tail).map((rest) => `${head}${message.slice(start, end + 1)}${rest}`)
  const out: string[] = []
  for (let i = start + kind[0].length; i < end; ) {
    const open = message.indexOf("{", i)
    if (open < 0 || open > end) break
    const close = closing(message, open)
    out.push(...flatten(`${head}${message.slice(open + 1, close).replace(/#/g, "{n}")}${tail}`))
    i = close + 1
  }
  return out
}

// A message with <tags> is several text nodes on the page: each piece between the tags is read on its own.
const MESSAGES = [...values(it as Catalog), ...values(financeIt as Catalog)].flatMap(flatten).flatMap((m) => m.split(/<\/?[a-z]+>/)).map((v) => v.replace(/\s+/g, " ").trim())
// The signed-in mock user's own name, email and initial (data); the brand; the acronyms CLAUDE.md keeps; Personal
// Finance's quick-add button, which #95 translates (remove it here then); the client form's example VAT number and email.
const OTHERS = ["T", "test", "test@example.com", "Alter Ego", "F24", "IRPEF", "IRES", "IRAP", "INPS", "SRL", "IT01234567890", "accounts@…"]
const EXACT = new Set(MESSAGES.concat(OTHERS))
// A message that is mostly placeholders ("{name}", "{a} · {b}") would match any text: only those with six letters
// of their own, or a word of their own at the start or the end, count.
const literal = (m: string) => m.replace(/\{[^{}]*(\{[^{}]*\}[^{}]*)*\}/g, "")
const anchored = (m: string) => /\p{L}{2,}/u.test(m.slice(0, m.indexOf("{"))) || /\p{L}{2,}/u.test(m.slice(m.lastIndexOf("}") + 1))
const PATTERNS = MESSAGES.filter((m) => m.includes("{") && ((literal(m).match(/[A-Za-zÀ-ÿ]/g) ?? []).length >= 6 || anchored(m))).map(pattern)
// A contract's state, lower-cased in code and on its own after the contract's linked name.
const STATES = new Set(values((it as Catalog & { solutions: { contractState: Catalog } }).solutions.contractState).map((v) => v.toLowerCase()))
// A quarter as Italian writes it ("T3 2026"): a letter and numbers, the way "Q3 2026" is not.
// A quarter alone ("T1"), the Quarters stat's label ("T4 · in corso": the status lower-cased in code) and a chart axis's
// thousands ("2k") are figures, not copy.
const NO_WORDS = /^([^A-Za-z]*|T[1-4]( \d{4})?|T[1-4] · (chiuso|in corso|pianificato)|[-−]?[\d.,]+k)$/
// A contract's quantity and rate ("80 ore/mese × 62,50 €/h", "12,5 gg") come from lib/engagements.ts, not the catalog:
// only the unit words below, numbers and the signs between them.
const UNIT_WORDS = new Set(["giorno", "giorni", "ora", "ore", "gg", "h", "mese", "mesi", "×"])
// A date as the Italian locale writes it: only the Italian month and weekday names and their abbreviations,
// lower case, numbers and punctuation. "Settings", "March" and "November" are not in it.
const DATE_WORDS = new Set(
  (
    "gennaio febbraio marzo aprile maggio giugno luglio agosto settembre ottobre novembre dicembre " +
    "gen feb mar apr mag giu lug ago set ott nov dic " +
    "lunedì martedì mercoledì giovedì venerdì sabato domenica lun mer gio ven sab dom"
  ).split(" "),
)
// Italian writes its month abbreviations in lower case ("mar 2026"); "Mar", "May" and "Oct" are English.
const ENGLISH_MONTH = /^(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)$/
const onlyWords = (run: string, words: Set<string>) => {
  const tokens = run.split(/[\s,·–./:€-]+/).filter(Boolean)
  return tokens.length > 0 && tokens.every((t) => /^\d+$/.test(t) || (!ENGLISH_MONTH.test(t) && words.has(t.toLowerCase())))
}
// A number the English way: a decimal point ("7.5", "€2.5k") or a comma grouping thousands ("2,509.15"). Italian writes
// "7,5" and "2.509,15", and puts the euro after the number ("3k €"), never before it ("€3k"); a dot before exactly three digits is its grouping, and "10.12.2026" is a date.
const ENGLISH_NUMBER = /(?<![\d.])\d+\.\d{1,2}(?![\d.])|\d,\d{3}(?!\d)|€\s?\d/
// A placeholder-only message ("{type}: {category}") cannot be a pattern: each side of it must be a catalog message.
const joined = (run: string) => run.includes(": ") && run.split(": ").every((part) => EXACT.has(part))

/** Whether a run of the page reads as Italian, a number, a date, a quantity or the brand. */
export function isClean(run: string, own: string[] = []): boolean {
  const known = (run: string) =>
    EXACT.has(run) || STATES.has(run) || NO_WORDS.test(run) || joined(run) || onlyWords(run, DATE_WORDS) || onlyWords(run, UNIT_WORDS) || PATTERNS.some((p) => p.test(run))
  // A line the page joins from parts in code ("<deal> · <when>", "<amount>/mese <message>", ", <message>", "· <message>"): each part is read on its own.
  const parts = (run: string) => run.replace(/^[\d.,\s]+€(\/mese)?\s+/, "").replace(/^[,·]\s*/, "").split(" · ").every((part) => part === "" || known(part))
  // A sentence the page strings from catalog pieces ("<name>, <client>: <line>. <state>, <dates>"): it passes when it
  // can be cut at its separators into runs that are each known.
  const pieces = (run: string) => {
    const cuts = [0, ...[...run.matchAll(/, |: |\. | · | /g)].map((m) => m.index! + m[0].length), run.length]
    const ok = [true]
    for (let end = 1; end < cuts.length; end++) {
      ok[end] = cuts.slice(0, end).some((start, i) => ok[i] && [run.slice(start, cuts[end]).trim(), run.slice(start, cuts[end]).replace(/[,:.·]?\s*$/, "").trim()].some(known))
    }
    return ok[cuts.length - 1]
  }
  const clean = (run: string) => known(run) || parts(run) || pieces(run)
  const withoutOwn = own.reduce((r, o) => r.split(o).join("0"), run)
  return !ENGLISH_NUMBER.test(withoutOwn) && (clean(run) || clean(withoutOwn))
}

/**
 * The text of the page that is not Italian. `own` is what the test itself created (a client, a deal): data, never
 * translated, taken out of a run before it is read. Longest first, so a whole name goes before its surname.
 * A text inside an <svg> that matches `chartText` is not read.
 */
export async function englishLeft(page: Page, own: string[] = [], chartText?: RegExp): Promise<string[]> {
  const runs = [...new Set(await page.evaluate(textRuns, chartText?.source))]
  return runs.filter((run) => !isClean(run, own))
}
