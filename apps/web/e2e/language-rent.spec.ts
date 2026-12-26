import { test, expect } from "./fixtures"
import { navigateTo, signIn, uniqueName } from "./helpers/test-utils"
import rentIt from "../../../packages/modules/rent/src/messages/it.json" with { type: "json" }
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
const MESSAGES = values({ ...(it as Catalog), ...(rentIt as Catalog) }).flatMap(flatten).flatMap((m) => m.split(/<\/?[a-z]+>/)).map((v) => v.replace(/\s+/g, " ").trim())
// Not in the catalogs this spec reads: the signed-in mock user's own name, email and initial (data); Personal Finance's
// quick-add button "Nuova transazione", which is Italian but lives in the finance catalog (this spec does not load it;
// language-finance.spec.ts scans it); and the toast announcer's label from the shared kit, which #96 translates.
// "Altre entrate" is the workbook's default word for money in, shown as the Add Movement description placeholder (#102's).
const OTHERS = ["T", "test", "test@example.com", "Nuova transazione", "Altre entrate"]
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
  return tokens.length > 0 && tokens.every((t) => /^\d+$/.test(t) || DATE_WORDS.has(t.toLowerCase()))
}

/**
 * The text of the page that is neither Italian from the catalog nor a number, a date or the brand. `own` is what
 * the test itself typed (a customer, an account): data, never translated, taken out of a run before it is read.
 */
async function englishLeft(page: Page, own: string[] = []): Promise<string[]> {
  // The grid's cell names read "<tenant>, <month>: <status in lower case>"; a lease line is led by "· ".
  const LOWER = new Set([...EXACT].map((m) => m.toLowerCase()))
  const cell = (run: string) => /^0, [^:,]+: /.test(run) && LOWER.has(run.slice(run.indexOf(": ") + 2).replace(/^[^:]*: /, "").replace(/, compresa una compensazione di [\d.,]+ euro$/, "").toLowerCase()) && isDate(run.slice(3, run.indexOf(": ")))
  const known = (run: string) => cell(run) || (run.startsWith("· ") && (EXACT.has(run.slice(2)) || PATTERNS.some((p) => p.test(run.slice(2))))) || EXACT.has(run) || NO_WORDS.test(run) || HOURS.test(run) || joined(run) || isDate(run) || PATTERNS.some((p) => p.test(run))
  // A run is fine as the page wrote it, or with the test's own data taken out of it ("es. 6500" is the catalog's, and also holds a typed 6500).
  const runs = [...new Set(await page.evaluate(textRuns))]
  return runs.filter((run) => !known(run) && !known(own.reduce((r, o) => r.split(o).join("0"), run)))
}

// An Italian browser, and the language setting left on its default (Browser).
test.use({ locale: "it-IT" })

const year = new Date().getFullYear()
/** This month as the Italian grid says it in a cell's name, and as a dialog title writes it. */
const month = new Date().toLocaleString("it", { month: "long" })
const monthTitle = `${month[0].toUpperCase()}${month.slice(1)} ${year}`

/** A company account, and a house with a lease of this year, seeded through the mock backend (a full page load would wipe it). */
async function seed(page: Page, o: { house: string; surname: string }) {
  await page.evaluate(async ({ house, surname, year }) => {
    const backend = (window as MockWindow).__mockBackend
    if (!backend) throw new Error("window.__mockBackend is missing: the e2e server must run the mock backend")
    const user = await backend.auth.getCurrentUser()
    if (!user) throw new Error("not signed in")
    await backend.db.createCompanyAccount(user.id, { name: "Banca uno", openingBalance: 0, openingDate: new Date(year - 1, 0, 1) })
    const t = await backend.db.createTenant(user.id, { firstName: "Marco", surname, taxId: "TX-1", street: "Via Roma 1", postcode: "50100", city: "Firenze", country: "Italia" })
    await backend.db.createLease(user.id, { tenantId: t.id, property: house, room: "Room 4", rent: 950, contribution: 150, startDate: `${year}-01-01`, endDate: `${year}-12-31` })
  }, { ...o, year })
}

test.describe("Italiano: Affitti", () => {
  test("a tenant, a lease and a payment are recorded in Italian, with nothing English left on screen", async ({ page, isMobile }) => {
    test.skip(!!isMobile, "The flow is checked on desktop")
    const house = uniqueName("Via Aurora")
    const surname = uniqueName("Rossi")
    const tenant = `Marta ${surname}`
    // Longest first: a run holding the whole name loses it before the surname alone is taken out.
    const own = [tenant, house, surname, "Room 1", "Banca uno", "Petra Rossi"]
    await signIn(page)
    await page.evaluate(async (year) => {
      const backend = (window as MockWindow).__mockBackend
      const user = await backend?.auth.getCurrentUser()
      if (!backend || !user) throw new Error("the e2e server must run the mock backend, signed in")
      await backend.db.createCompanyAccount(user.id, { name: "Banca uno", openingBalance: 0, openingDate: new Date(year - 1, 0, 1) })
    }, year)

    await navigateTo(page, "Affitti", "/rent")
    await expect(page.getByRole("heading", { level: 1, name: "Affitti" })).toBeVisible()
    await expect(page.getByText("Nessun contratto", { exact: true })).toBeVisible()
    expect(await englishLeft(page)).toEqual([])

    // A tenant, with the dialog open and with a form error showing.
    await page.getByRole("button", { name: "Nuovo inquilino" }).click()
    const tenantDialog = page.getByRole("dialog", { name: "Nuovo inquilino" })
    await tenantDialog.getByRole("button", { name: "Salva" }).click()
    await expect(tenantDialog.getByText("Il nome è obbligatorio")).toBeVisible()
    expect(await englishLeft(page)).toEqual([])
    await tenantDialog.getByLabel("Nome", { exact: true }).fill("Marta")
    await tenantDialog.getByLabel("Cognome").fill(surname)
    await tenantDialog.getByLabel("Codice fiscale (facoltativo)").fill("RSSMRT80A01H501U")
    await tenantDialog.getByLabel("Via e numero").fill("Via Roma 1")
    await tenantDialog.getByLabel("CAP").fill("50100")
    await tenantDialog.getByLabel("Città").fill("Firenze")
    await tenantDialog.getByLabel("Paese").fill("Italia")
    expect(await englishLeft(page, own)).toEqual([])
    await tenantDialog.getByRole("button", { name: "Salva" }).click()
    await expect(tenantDialog).toBeHidden()

    // The tenant goes straight on to a lease; close it, to see the empty form and its errors.
    await page.getByRole("dialog", { name: "Nuovo contratto" }).getByRole("button", { name: "Annulla" }).click()

    // A lease in a new house: the form with its errors, and the property list offering to add the name.
    await page.getByRole("button", { name: "Nuovo contratto" }).click()
    const leaseDialog = page.getByRole("dialog", { name: "Nuovo contratto" })
    await leaseDialog.getByRole("button", { name: "Salva" }).click()
    await expect(leaseDialog.getByText("L'inquilino è obbligatorio")).toBeVisible()
    expect(await englishLeft(page, own)).toEqual([])
    await leaseDialog.getByRole("combobox", { name: "Inquilino" }).click()
    await page.getByRole("option", { name: tenant }).click()
    await leaseDialog.getByRole("combobox", { name: "Immobile" }).click()
    await leaseDialog.getByRole("combobox", { name: "Immobile" }).fill(house)
    await expect(page.getByRole("option", { name: `Aggiungi “${house}” come nuovo immobile` })).toBeVisible()
    expect(await englishLeft(page, own)).toEqual([])
    await leaseDialog.getByLabel("Camera").fill("Room 1")
    await leaseDialog.getByLabel("Affitto mensile").fill("1050")
    await leaseDialog.getByLabel("Contributo spese mensile (facoltativo)").fill("150")
    await leaseDialog.getByLabel("Pagato da (facoltativo)").fill("Petra Rossi")
    await leaseDialog.getByLabel("Inizio").fill(`${year}-01-01`)
    await leaseDialog.getByLabel("Fine").fill(`${year}-12-31`)
    await leaseDialog.getByRole("button", { name: "Salva" }).click()
    await expect(leaseDialog).toBeHidden()

    // The page with a lease on it: the summary, the grid, the house header.
    const block = page.getByRole("region", { name: house })
    await expect(block).toContainText("1 contratto · 1 camera")
    await expect(block).toContainText("di contributo spese · pagato da Petra Rossi")
    expect(await englishLeft(page, own)).toEqual([])

    // The month: its dialog, then the payment with an offset, saved.
    await block.getByRole("button", { name: new RegExp(`^${tenant}, ${month}:`) }).click()
    const cell = page.getByRole("dialog", { name: monthTitle })
    await expect(cell.getByText("Nessun pagamento registrato per questo mese.")).toBeVisible()
    expect(await englishLeft(page, own)).toEqual([])
    await cell.getByRole("button", { name: "Registra pagamento" }).click()
    const payment = page.getByRole("dialog", { name: "Registra pagamento" })
    await payment.getByRole("checkbox", { name: "Meno una compensazione" }).click()
    await payment.getByLabel("Importo della compensazione").fill("100")
    await payment.getByLabel("Per cosa").fill("Idraulico")
    await payment.getByLabel("Numero fattura (facoltativo)").fill("21/26")
    await expect(payment.getByText(/^Salva affitto .* e contributo spese .* come Affitti e altri ricavi, e un costo di /)).toBeVisible()
    expect(await englishLeft(page, own.concat("Idraulico", "21/26"))).toEqual([])
    await payment.getByRole("button", { name: "Registra pagamento" }).click()
    await expect(payment).toBeHidden()
    await expect(block.getByRole("button", { name: new RegExp(`^${tenant}, ${month}: pagato`) })).toBeVisible()
    expect(await englishLeft(page, own.concat("Idraulico", "21/26"))).toEqual([])

    // The lease: its dialog (where it stands), Renew, and End Tenancy with its error.
    await block.getByRole("button", { name: `Modifica il contratto di ${tenant}, Room 1` }).click()
    const edit = page.getByRole("dialog", { name: "Modifica contratto" })
    await expect(edit).toContainText(/termina (tra \d+ mes[ei]|questo mese)/)
    expect(await englishLeft(page, own)).toEqual([])
    await edit.getByRole("button", { name: "Rinnova" }).click()
    const renew = page.getByRole("dialog", { name: "Rinnova contratto" })
    await expect(renew.getByText("Un anno dopo.")).toBeVisible()
    expect(await englishLeft(page, own)).toEqual([])
    await renew.getByRole("button", { name: "Annulla" }).click()
    await block.getByRole("button", { name: `Modifica il contratto di ${tenant}, Room 1` }).click()
    await page.getByRole("dialog", { name: "Modifica contratto" }).getByRole("button", { name: "Termina contratto" }).click()
    const end = page.getByRole("dialog", { name: "Termina contratto" })
    await end.getByRole("button", { name: "Termina contratto" }).click()
    await expect(end.getByText("L'ultimo giorno è obbligatorio")).toBeVisible()
    expect(await englishLeft(page, own)).toEqual([])
    await end.getByRole("button", { name: "Annulla" }).click()

    // What the payment saved is Italian too, in the Cash Book: the workbook's words, with the room.
    await navigateTo(page, "Prima nota", "/cash-book")
    await expect(page.getByText(`Affitto ${month} ${year}, Room 1`).first()).toBeVisible()
    await expect(page.getByText(`Contributo ${month} ${year}, Room 1`).first()).toBeVisible()
    await expect(page.getByText(`Idraulico, detratto dall'affitto di ${tenant}`).first()).toBeVisible()
  })

  test("the rent link fields inside the movement and the cost dialogs keep no English literal", async ({ page, isMobile }) => {
    test.skip(!!isMobile, "The flow is checked on desktop")
    const house = uniqueName("Via Aurora")
    const surname = uniqueName("Gallo")
    const own = [`Marco ${surname}`, house, surname, "Room 4", "Banca uno"]
    await signIn(page)
    await seed(page, { house, surname })

    await navigateTo(page, "Prima nota", "/cash-book")
    await page.getByRole("button", { name: "Aggiungi movimento" }).click()
    const movement = page.getByRole("dialog", { name: "Aggiungi movimento" })
    await movement.getByRole("button", { name: "Entrata", exact: true }).click()
    await movement.getByRole("combobox", { name: "Tipo" }).click()
    await page.getByRole("option", { name: "Affitti e altri ricavi" }).click()
    await movement.getByLabel("Importo").fill("950")
    await movement.getByLabel("Centro di costo (facoltativo)").fill(house)
    const link = movement.getByRole("region", { name: "Affitto" })
    await link.getByRole("combobox", { name: "Contratto (facoltativo)" }).click()
    await page.getByRole("option", { name: new RegExp(`^Marco ${surname} · Room 4 · gen ${year} – dic ${year}`) }).click()
    await expect(link.getByRole("combobox", { name: "Per il mese" })).toBeVisible()
    await expect(link.getByText("Parte")).toBeVisible()
    expect(await englishLeft(page, own)).toEqual([])
    // A filled dialog stays open on Escape: it closes by its X.
    await movement.getByRole("button", { name: "Chiudi" }).click()

    await navigateTo(page, "Costi", "/costs")
    await page.getByRole("button", { name: "Aggiungi costo", exact: true }).click()
    const cost = page.getByRole("dialog", { name: "Nuovo costo" })
    await cost.getByLabel("Descrizione").fill("Camera durante i lavori")
    await cost.getByLabel(/^Importo/).first().fill("520")
    await cost.getByLabel("Centro di costo (facoltativo)").fill(house)
    await expect(cost.getByRole("heading", { name: "Compensazione sull'affitto" })).toBeVisible()
    expect(await englishLeft(page, own.concat("Camera durante i lavori"))).toEqual([])
  })
})
