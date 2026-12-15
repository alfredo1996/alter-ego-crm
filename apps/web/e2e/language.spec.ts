import { test, expect } from "./fixtures"
import { navigateTo, signIn } from "./helpers/test-utils"
import financeIt from "../../../packages/modules/finance/src/messages/it.json" with { type: "json" }
import it from "../src/messages/it.json" with { type: "json" }

import type { Locator, Page } from "@playwright/test"

type Catalog = { [key: string]: string | Catalog }
const flat = (c: Catalog, p = ""): [string, string][] => Object.entries(c).flatMap(([k, v]) => (typeof v === "string" ? [[p + k, v] as [string, string]] : flat(v, `${p}${k}.`)))

/** The text of a subtree: every text node, and the words an element carries in its attributes. Runs in the page. */
function textRuns(root: Element): string[] {
  const runs: string[] = []
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const text = node.textContent?.replace(/\s+/g, " ").trim()
    if (text) runs.push(text)
  }
  for (const el of [root, ...root.querySelectorAll("*")]) {
    for (const attr of ["aria-label", "placeholder", "title"]) {
      const value = el.getAttribute(attr)?.trim()
      if (value) runs.push(value)
    }
  }
  return runs
}

/**
 * An Italian run is one the Italian catalogs wrote (a message, its {placeholders} filled), the user's own data, or a
 * name or acronym the app keeps in English. No length floor, and no key is exempt: a literal never moved to a catalog fails.
 */
const KEPT = new Set(["Alter Ego", "English", "Italiano", "Browser", "Dashboard", "Budget", "Report", "API", "MCP", "JSON", "Claude", "NEXT_PUBLIC_PLUGINS", "finance", "consulting", "accounting", "rent"])
// The signed-in user's initials, name and address, a currency code, a key prefix and a date are data, not copy.
const DATA = [/^[A-Z]{1,3}$/, /^[€$£]$/, /^[a-z]+(,[a-z]+)*$/, /^(English|Italiano|Deutsch|Français|Español)( \(.+\))?$/, /^test@example\.com$/, /^Test User$/, /^[\w.-]+@[\w.-]+$/, /^ae_\w+…?$/, /^\d{2}\/\d{2}\/\d{4}$/, /^[€$£]?[\d.,]+ ?[€$£]?( · \d{2}\/\d{2}\/\d{4})?$/]
// A plural message is one text per branch; `#` is the count and `{name}` a value, each any run of characters.
const PLURAL = /\{\w+, plural,((?:\s*(?:=\d+|\w+)\s*\{[^{}]*\})+)\s*\}/
function variants(message: string): string[] {
  const block = PLURAL.exec(message)
  if (!block) return [message]
  const branches = [...block[1].matchAll(/\{([^{}]*)\}/g)].map((m) => m[1])
  return branches.flatMap((branch) => variants(message.replace(block[0], branch)))
}
// A rich message (`<chip>…</chip>`) reaches the page as several text nodes: each piece between tags is a run of its own.
const messageRegexes = [...flat(it), ...flat(financeIt)].flatMap(([, value]) =>
  variants(value)
    .flatMap((text) => [text.replace(/<\/?\w+>/g, ""), ...(/<\w+>/.test(text) ? text.split(/<\/?\w+>/) : [])])
    .map((text) => text.trim().replace(/\{[^{}]*\}|#/g, "\u0000"))
    // A message that is only values ("{count}") says nothing in Italian: it must not excuse any run.
    .filter((text) => /\p{L}/u.test(text.replaceAll("\u0000", "")))
    .map((text) => new RegExp(`^${text.split("\u0000").map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join(".*?")}$`, "s")),
)
function isItalian(run: string): boolean {
  return KEPT.has(run) || DATA.some((re) => re.test(run)) || messageRegexes.some((re) => re.test(run))
}

/** The sidebar, or on a phone the open nav sheet. */
async function sidebar(page: Page): Promise<Locator> {
  const open = page.getByRole("button", { name: /open navigation|apri la navigazione/i })
  if (await open.isVisible()) {
    await open.click()
    return page.getByRole("dialog")
  }
  return page.locator("aside")
}

async function closeSheet(page: Page) {
  const dialog = page.getByRole("dialog")
  if (await dialog.isVisible()) await page.keyboard.press("Escape")
}

/** The mock backend forgets the session on a reload: sign in again, on the same device. */
async function reload(page: Page) {
  await page.reload()
  await signIn(page)
}

async function expectItalian(page: Page) {
  await expect(page.getByRole("heading", { level: 1, name: "Impostazioni" })).toBeVisible()
  await expect(page.getByRole("navigation", { name: "In questa pagina" }).getByRole("link", { name: "Profilo" })).toBeVisible()
  await expect(page.getByRole("group", { name: "Tema" })).toBeVisible()
  await expect(page.getByRole("group", { name: "Lingua" })).toBeVisible()
  const side = await sidebar(page)
  for (const name of ["Finanze personali", "Consulenza", "Contabilità", "Affitti"]) await expect(side.getByRole("button", { name })).toBeVisible()
  await expect(side.getByRole("link", { name: "Impostazioni" })).toBeVisible()
  await closeSheet(page)
}

async function expectEnglish(page: Page) {
  await expect(page.getByRole("heading", { level: 1, name: "Settings" })).toBeVisible()
  const side = await sidebar(page)
  for (const name of ["Personal Finance", "Consulting", "Accounting", "Rent"]) await expect(side.getByRole("button", { name })).toBeVisible()
  await expect(side.getByRole("link", { name: "Settings" })).toBeVisible()
  await closeSheet(page)
}

test.describe("Language", () => {
  test("Italiano turns Settings and the sidebar Italian, survives a reload, and English turns them back", async ({ page }) => {
    await signIn(page)
    await expectEnglish(page)

    await page.getByRole("button", { name: "Italiano" }).click()
    await expectItalian(page)
    await expect(page.getByRole("button", { name: "Italiano" })).toHaveAttribute("aria-pressed", "true")
    expect(await page.evaluate(() => document.documentElement.lang)).toBe("it")

    await reload(page)
    await expectItalian(page)

    await page.getByRole("button", { name: "English" }).click()
    await expectEnglish(page)
    expect(await page.evaluate(() => document.documentElement.lang)).toBe("en")
  })

  test("the tab title follows the language, without a reload, and the route", async ({ page }) => {
    await signIn(page)
    await expect(page.getByRole("heading", { level: 1, name: "Settings" })).toBeVisible()
    await expect(page).toHaveTitle("Settings")

    await page.getByRole("button", { name: "Italiano" }).click()
    await expect(page).toHaveTitle("Impostazioni")

    await navigateTo(page, "Fatture", "/invoices")
    await expect(page.getByRole("heading", { level: 1, name: "Fatture" })).toBeVisible()
    await expect(page).toHaveTitle("Fatture")

    await navigateTo(page, "Impostazioni", "/settings")
    await expect(page.getByRole("heading", { level: 1, name: "Impostazioni" })).toBeVisible()
    await expect(page).toHaveTitle("Impostazioni")
    await page.getByRole("button", { name: "English" }).click()
    await expect(page).toHaveTitle("Settings")
  })

  test("a route whose metadata arrives late does not put its English title back", async ({ page }) => {
    await signIn(page)
    await page.getByRole("button", { name: "Italiano" }).click()
    await expect(page).toHaveTitle("Impostazioni")
    // Next commits the route before its metadata title streams in: slow the route payloads down.
    await page.route("**/*_rsc=*", async (route) => {
      await new Promise((resolve) => setTimeout(resolve, 800))
      await route.continue()
    })

    await navigateTo(page, "Fatture", "/invoices")
    await expect(page.getByRole("heading", { level: 1, name: "Fatture" })).toBeVisible()
    // Wait out the late metadata, then require the Italian title to hold.
    await page.waitForTimeout(2_000)
    await expect(page).toHaveTitle("Fatture")
  })

  test("every run of text in Settings and the sidebar is Italian under Italiano", async ({ page }) => {
    await signIn(page)
    await page.getByRole("button", { name: "Italiano" }).click()
    await expect(page.getByRole("heading", { level: 1, name: "Impostazioni" })).toBeVisible()
    // The profile form is part of the page too.
    await page.getByRole("button", { name: "Modifica" }).first().click()
    await expect(page.getByLabel("Nome visualizzato")).toBeVisible()

    const runs = new Set<string>()
    const collect = async (root: Locator) => {
      for (const run of await root.evaluate(textRuns)) runs.add(run)
    }
    await collect(page.getByRole("main"))
    const side = await sidebar(page)
    // Open every group: a closed one hides its links, and their names are part of the sidebar.
    for (const group of await side.getByRole("button", { expanded: false }).all()) await group.click()
    await collect(side)

    const left = [...runs].filter((run) => !isItalian(run))
    expect(left).toEqual([])
    // The walk really read the page: both owners' words are in it.
    expect(runs.has("Impostazioni")).toBe(true)
    expect(runs.has("Zona pericolosa")).toBe(true)
    expect(runs.has("Categorie e tag")).toBe(true)
  })

  test.describe("Browser on an Italian browser", () => {
    test.use({ locale: "it-IT" })
    test("opens in Italian, with no hydration warning", async ({ page }) => {
      // A production build reports a mismatch as an uncaught "Minified React error #418" (#423, #425), on pageerror, not the console.
      const warnings: string[] = []
      const hydration = /#418|#423|#425|hydrat/i
      page.on("console", (m) => hydration.test(m.text()) && warnings.push(m.text()))
      page.on("pageerror", (e) => hydration.test(e.message) && warnings.push(e.message))
      await signIn(page)
      await expectItalian(page)
      await reload(page)
      await expectItalian(page)
      expect(warnings).toEqual([])
    })
  })

  test.describe("Browser on an English browser", () => {
    test.use({ locale: "en-US" })
    test("opens in English", async ({ page }) => {
      await signIn(page)
      await expectEnglish(page)
    })
  })

  test.describe("Italiano stored on the device", () => {
    test.use({ locale: "en-US" })
    test("is Italian from the first heading of the page after a reload: no flash of English", async ({ page }) => {
      await signIn(page)
      await page.getByRole("button", { name: "Italiano" }).click()
      await expectItalian(page)
      const seen: string[] = []
      await page.exposeFunction("sawHeading", (text: string) => seen.push(text))
      await page.addInitScript(() => {
        new MutationObserver(() => {
          const h = document.querySelector("h1")
          if (h?.textContent && location.pathname === "/settings") (window as unknown as { sawHeading: (t: string) => void }).sawHeading(h.textContent)
        }).observe(document, { childList: true, subtree: true, characterData: true })
      })
      await reload(page)
      await expectItalian(page)
      expect(seen.length).toBeGreaterThan(0)
      expect([...new Set(seen)]).toEqual(["Impostazioni"])
    })
  })
})
