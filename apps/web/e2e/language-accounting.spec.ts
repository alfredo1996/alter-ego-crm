import { test, expect } from "./fixtures"
import { navigateTo, signIn, uniqueName } from "./helpers/test-utils"
import it from "../src/messages/it.json" with { type: "json" }

import type { BackendAdapter } from "@/lib/backend"
import type { Page } from "@playwright/test"

type MockWindow = Window & { __mockBackend?: BackendAdapter }
type Catalog = { [key: string]: string | Catalog }
const values = (c: Catalog): string[] => Object.values(c).flatMap((v) => (typeof v === "string" ? [v] : values(v)))

/** Every text node of the page, and the words its elements carry in their attributes. Runs in the page. */
function textRuns(): string[] {
  const runs: string[] = []
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT)
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    if (["SCRIPT", "STYLE"].includes(node.parentElement?.tagName ?? "")) continue
    const text = node.textContent?.replace(/\s+/g, " ").trim()
    if (text) runs.push(text)
  }
  for (const el of document.body.querySelectorAll("*")) {
    for (const attr of ["aria-label", "placeholder", "title", "alt"]) {
      const value = el.getAttribute(attr)?.trim()
      if (value) runs.push(value)
    }
  }
  return runs
}

/** A catalog message as a pattern: its {placeholders} (and ICU branches) match anything. */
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
  return new RegExp(`^${out.replace(/\s+/g, "\\s*")}$`)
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
 * Left whole, "{kind, select, credit {Nota di credito {number}} other {Fattura {number}}}" reads as one placeholder
 * and its pattern matches any text at all, so English left on a screen would pass the scan.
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

// What may stay as it is under Italiano: the catalog's own messages, numbers and dates, and the brand.
// A message with <b>tags</b> is several text nodes on the page: each piece between the tags is read on its own.
const MESSAGES = values(it as Catalog).flatMap(flatten).flatMap((m) => m.split(/<\/?[a-z]+>/)).map((v) => v.replace(/\s+/g, " ").trim())
// Not in the catalogs this spec reads: the signed-in mock user's own name, email and initial (data); Personal Finance's
// quick-add button "Nuova transazione", which is Italian but lives in the finance catalog (this spec does not load it;
// language-finance.spec.ts scans it); and the toast announcer's label from the shared kit, which #96 translates.
const OTHERS = ["T", "test", "test@example.com", "Nuova transazione"]
const EXACT = new Set(MESSAGES.concat("Alter Ego", "Excel", "XML", "PDF", "F24", "IRPEF", "IRES", "IRAP", "INPS", "SRL", ...OTHERS))
// A message that is mostly placeholders ("{name}", "{a} · {b}", "{head} e {last}") would match any text: only those with
// six letters of their own, or a word of their own at the start or the end ("dal {day}", "es. {amount}"), count.
const literal = (m: string) => m.replace(/\{[^{}]*(\{[^{}]*\}[^{}]*)*\}/g, "")
const anchored = (m: string) => /\p{L}{2,}/u.test(m.slice(0, m.indexOf("{"))) || /\p{L}{2,}/u.test(m.slice(m.lastIndexOf("}") + 1))
const PATTERNS = MESSAGES.filter((m) => m.includes("{") && ((literal(m).match(/[A-Za-zÀ-ÿ]/g) ?? []).length >= 6 || anchored(m))).map(pattern)
const NO_WORDS = /^[^A-Za-z]*$/
// A placeholder-only message ("{type}: {category}") cannot be a pattern: each side of it must be a catalog message.
const joined = (run: string) => run.includes(": ") && run.split(": ").every((part) => EXACT.has(part))
// The unit of hours, "(8 h)", is the same in both languages.
const HOURS = /^\(?\d[\d.,]* h\)?$/
// A date as the Italian locale writes it: only the full Italian month and weekday names and their abbreviations,
// lower case, numbers and punctuation. "Settings", "General", "March" and "November" are not in it.
const DATE_WORDS = new Set(
  (
    "gennaio febbraio marzo aprile maggio giugno luglio agosto settembre ottobre novembre dicembre " +
    "gen feb mar apr mag giu lug ago set ott nov dic " +
    "lunedì martedì mercoledì giovedì venerdì sabato domenica lun mer gio ven sab dom"
  ).split(" "),
)
const isDate = (run: string) => {
  const tokens = run.split(/[\s,·–./:€-]+/).filter(Boolean)
  return tokens.length > 0 && tokens.every((t) => /^\d+$/.test(t) || DATE_WORDS.has(t))
}

/**
 * The text of the page that is neither Italian from the catalog nor a number, a date or the brand. `own` is what
 * the test itself typed (a customer, an account): data, never translated, taken out of a run before it is read.
 */
async function englishLeft(page: Page, own: string[] = []): Promise<string[]> {
  const known = (run: string) => EXACT.has(run) || NO_WORDS.test(run) || HOURS.test(run) || joined(run) || isDate(run) || PATTERNS.some((p) => p.test(run))
  // A run is fine as the page wrote it, or with the test's own data taken out of it ("es. 6500" is the catalog's, and also holds a typed 6500).
  const runs = [...new Set(await page.evaluate(textRuns))]
  return runs.filter((run) => !known(run) && !known(own.reduce((r, o) => r.split(o).join("0"), run)))
}

// An Italian browser, and the language setting left on its default (Browser).
test.use({ locale: "it-IT" })

test.describe("Italiano: Invoices, Cash Book, Costs and Month End", () => {
  test("the four pages keep no English literal, empty and with their dialogs open", async ({ page, isMobile }) => {
    test.skip(!!isMobile, "The sidebar's links are checked on desktop")
    await signIn(page)

    await navigateTo(page, "Fatture", "/invoices")
    await expect(page.getByRole("heading", { level: 1, name: "Fatture" })).toBeVisible()
    expect(await englishLeft(page)).toEqual([])

    await navigateTo(page, "Prima nota", "/cash-book")
    await expect(page.getByRole("heading", { level: 1, name: "Prima nota" })).toBeVisible()
    expect(await englishLeft(page)).toEqual([])
    await page.getByRole("button", { name: "Aggiungi il tuo primo conto" }).click()
    await expect(page.getByRole("dialog", { name: "Conti dell'azienda" })).toBeVisible()
    expect(await englishLeft(page)).toEqual([])
    await page.keyboard.press("Escape")

    await page.getByRole("button", { name: "Importa Excel" }).first().click()
    await expect(page.getByRole("dialog", { name: "Importa Excel" })).toBeVisible()
    expect(await englishLeft(page)).toEqual([])
    await page.keyboard.press("Escape")

    await navigateTo(page, "Costi", "/costs")
    await expect(page.getByRole("heading", { level: 1, name: "Costi" })).toBeVisible()
    expect(await englishLeft(page)).toEqual([])
    await page.getByRole("button", { name: "Aggiungi costo", exact: true }).click()
    await expect(page.getByRole("dialog", { name: "Nuovo costo" })).toBeVisible()
    expect(await englishLeft(page)).toEqual([])
    await page.keyboard.press("Escape")

    // A recurring cost paid every three months: the preview of its next payments is worded too.
    await page.getByRole("button", { name: "Aggiungi costo ricorrente" }).click()
    const recurring = page.getByRole("dialog", { name: "Nuovo costo ricorrente" })
    await recurring.getByLabel(/^Importo/).fill("40")
    await recurring.getByLabel(/^Ogni \(mesi\)/).fill("3")
    await expect(recurring.getByText(/^Prossimi pagamenti: /)).toBeVisible()
    expect(await englishLeft(page)).toEqual([])
    // A filled dialog stays open on Escape: it closes by its X.
    await recurring.getByRole("button", { name: "Chiudi" }).click()

    await navigateTo(page, "Chiusura mese", "/month-end")
    await expect(page.getByRole("heading", { level: 1, name: "Chiusura mese" })).toBeVisible()
    expect(await englishLeft(page)).toEqual([])
  })

  test("an invoice is recorded and a Cash Book row added, in Italian, with nothing English left on screen", async ({ page, isMobile }) => {
    test.skip(!!isMobile, "The flow is checked on desktop")
    const customer = uniqueName("Cliente")
    const own = [customer, "Banca principale"]
    await signIn(page)
    await page.evaluate(async (name) => {
      const backend = (window as MockWindow).__mockBackend
      if (!backend) throw new Error("window.__mockBackend is missing: the e2e server must run the mock backend")
      const user = await backend.auth.getCurrentUser()
      if (!user) throw new Error("not signed in")
      await backend.db.createClient(user.id, { name })
    }, customer)

    await navigateTo(page, "Fatture", "/invoices")
    await page.getByRole("button", { name: "Crea fattura" }).first().click()
    const sheet = page.getByRole("dialog", { name: "Registra fattura" })
    await sheet.getByRole("combobox").first().click()
    await page.getByRole("option", { name: customer }).click()
    await sheet.getByLabel("Numero fattura").fill("1/2026")
    await sheet.getByLabel("Importo netto").fill("1000")
    // The sheet with a customer and its amounts on it, before it is saved.
    expect(await englishLeft(page, own)).toEqual([])
    await sheet.getByRole("button", { name: "Registra fattura" }).click()
    await expect(sheet).toBeHidden()
    // The invoice's row, and the page around it.
    await expect(page.getByRole("row").filter({ hasText: "1/2026" }).filter({ hasText: customer }).first()).toBeVisible()
    expect(await englishLeft(page, own)).toEqual([])

    await navigateTo(page, "Prima nota", "/cash-book")
    await page.getByRole("button", { name: "Aggiungi il tuo primo conto" }).click()
    const accounts = page.getByRole("dialog", { name: "Conti dell'azienda" })
    await accounts.getByLabel("Nome").fill("Banca principale")
    await accounts.getByLabel("Saldo iniziale").fill("1000")
    await accounts.getByRole("button", { name: "Aggiungi conto" }).click()
    await expect(accounts.getByText("Banca principale", { exact: true })).toBeVisible()
    expect(await englishLeft(page, own)).toEqual([])
    await accounts.getByRole("button", { name: "Chiudi" }).click()

    await page.getByRole("button", { name: "Aggiungi movimento" }).click()
    const movement = page.getByRole("dialog", { name: "Aggiungi movimento" })
    await movement.getByRole("button", { name: "Uscita" }).click()
    await movement.getByLabel("Importo").fill("50")
    // The dialog with an amount typed: its placeholders are the words a blank description will be saved with.
    await expect(movement.getByPlaceholder("Altro")).toBeVisible()
    expect(await englishLeft(page, own)).toEqual([])
    await movement.getByRole("button", { name: "Salva", exact: true }).click()
    await expect(movement).toBeHidden()
    // The row itself, saved with the Italian default, and the page with the account, the invoice and the movement.
    await expect(page.getByRole("row").filter({ hasText: "Altro" }).first()).toBeVisible()
    expect(await englishLeft(page, own)).toEqual([])
  })
})
