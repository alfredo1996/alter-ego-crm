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

// What may stay as it is under Italiano: the catalog's own messages, numbers and dates, and the brand.
const MESSAGES = values(it as Catalog).map((v) => v.replace(/\s+/g, " ").trim())
const EXACT = new Set(MESSAGES.concat("Alter Ego", "Excel", "XML", "PDF", "F24", "IRPEF", "IRES", "IRAP", "INPS", "SRL"))
// A message that is mostly placeholders ("{name}", "{a} · {b}") would match anything: only those with words of their own count.
const literal = (m: string) => m.replace(/\{[^{}]*(\{[^{}]*\}[^{}]*)*\}/g, "")
const PATTERNS = MESSAGES.filter((m) => m.includes("{") && (literal(m).match(/[A-Za-zÀ-ÿ]/g) ?? []).length >= 6).map(pattern)
const NO_WORDS = /^[^A-Za-z]*$/
const ITALIAN_DATE = /^(\d{1,2} )?(gen|feb|mar|apr|mag|giu|lug|ago|set|ott|nov|dic)[a-z]*( \d{4})?$/i

async function englishLeft(page: Page): Promise<string[]> {
  const runs = [...new Set(await page.evaluate(textRuns))]
  return runs.filter((run) => !EXACT.has(run) && !NO_WORDS.test(run) && !ITALIAN_DATE.test(run) && !PATTERNS.some((p) => p.test(run)))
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

    await navigateTo(page, "Costi", "/costs")
    await expect(page.getByRole("heading", { level: 1, name: "Costi" })).toBeVisible()
    expect(await englishLeft(page)).toEqual([])
    await page.getByRole("button", { name: "Aggiungi costo", exact: true }).click()
    await expect(page.getByRole("dialog", { name: "Nuovo costo" })).toBeVisible()
    expect(await englishLeft(page)).toEqual([])
    await page.keyboard.press("Escape")

    await navigateTo(page, "Chiusura mese", "/month-end")
    await expect(page.getByRole("heading", { level: 1, name: "Chiusura mese" })).toBeVisible()
    expect(await englishLeft(page)).toEqual([])
  })

  test("an invoice is recorded and a Cash Book row added, in Italian", async ({ page, isMobile }) => {
    test.skip(!!isMobile, "The flow is checked on desktop")
    const customer = uniqueName("Cliente")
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
    await sheet.getByRole("button", { name: "Registra fattura" }).click()
    await expect(sheet).toBeHidden()
    await expect(page.getByText(/Fattura 1\/2026/).first()).toBeVisible()

    await navigateTo(page, "Prima nota", "/cash-book")
    await page.getByRole("button", { name: "Aggiungi il tuo primo conto" }).click()
    const accounts = page.getByRole("dialog", { name: "Conti dell'azienda" })
    await accounts.getByLabel("Nome").fill("Banca principale")
    await accounts.getByLabel("Saldo iniziale").fill("1000")
    await accounts.getByRole("button", { name: "Aggiungi conto" }).click()
    await expect(accounts.getByText("Banca principale", { exact: true })).toBeVisible()
    await accounts.getByRole("button", { name: "Chiudi" }).click()

    await page.getByRole("button", { name: "Aggiungi movimento" }).click()
    const movement = page.getByRole("dialog", { name: "Aggiungi movimento" })
    await movement.getByRole("button", { name: "Uscita" }).click()
    await movement.getByLabel("Importo").fill("50")
    await movement.getByRole("button", { name: "Salva", exact: true }).click()
    await expect(movement).toBeHidden()
    await expect(page.getByText(/Aggiunto:/).first()).toBeVisible()
  })
})
