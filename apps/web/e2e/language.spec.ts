import { test, expect } from "./fixtures"
import { signIn } from "./helpers/test-utils"
import en from "../src/messages/en.json" with { type: "json" }
import it from "../src/messages/it.json" with { type: "json" }


import type { Locator, Page } from "@playwright/test"

type Catalog = { [key: string]: string | Catalog }
const flat = (c: Catalog, p = ""): [string, string][] => Object.entries(c).flatMap(([k, v]) => (typeof v === "string" ? [[p + k, v] as [string, string]] : flat(v, `${p}${k}.`)))
const itOf = new Map(flat(it))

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

  test("no English text is left in the sections Settings owns under Italiano", async ({ page }) => {
    await signIn(page)
    await page.getByRole("button", { name: "Italiano" }).click()
    await expect(page.getByRole("heading", { level: 1, name: "Impostazioni" })).toBeVisible()
    await page.getByRole("button", { name: "Modifica" }).first().click()
    await expect(page.getByLabel("Nome visualizzato")).toBeVisible()
    await page.getByRole("button", { name: "Annulla" }).click()

    const text = await page.getByRole("main").innerText()
    // What the app writes itself, in English, that Italian words replace. Not the Personal Finance sections
    // (their own package, translated with it): its Data heading and its "Language and Format" row are the words of this list it shares.
    const allowed = new Set(["Data", "Language", "English", "Italiano", "Browser", "Email", "Dashboard"])
    const left = flat(en)
      .filter(([key, value]) => key.startsWith("settings.") && value !== itOf.get(key) && !allowed.has(value) && value.length >= 5 && !/[{<]/.test(value))
      .filter(([, value]) => text.includes(value))
      .map(([key]) => key)
    expect(left).toEqual([])
  })

  test.describe("Browser on an Italian browser", () => {
    test.use({ locale: "it-IT" })
    test("opens in Italian, with no hydration warning", async ({ page }) => {
      const warnings: string[] = []
      page.on("console", (m) => /hydrat/i.test(m.text()) && warnings.push(m.text()))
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
