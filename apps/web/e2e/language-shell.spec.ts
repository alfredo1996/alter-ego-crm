import { test, expect } from "./fixtures"
import { navigateTo, uniqueName } from "./helpers/test-utils"
import financeIt from "../../../packages/modules/finance/src/messages/it.json" with { type: "json" }
import it from "../src/messages/it.json" with { type: "json" }

import type { Page } from "@playwright/test"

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

// What may stay as it is under Italiano: the Italian catalogs' own messages (Radix fills {hotkey} in the toasts' region), plus the brand.
const ITALIAN = new Set([...values(it), ...values(financeIt)].map((v) => v.replace("{hotkey}", "F8")).concat("Alter Ego"))

async function englishLeft(page: Page): Promise<string[]> {
  return [...new Set(await page.evaluate(textRuns))].filter((run) => !ITALIAN.has(run))
}

// An Italian browser, and the language setting left on its default (Browser).
test.use({ locale: "it-IT" })

test.describe("Italiano: sign-in, the shared kit and the app frame", () => {
  test("the sign-in, register and not-found pages keep no English literal", async ({ page }) => {
    await page.goto("/login")
    await expect(page.getByRole("heading", { level: 1, name: "Accedi" })).toBeVisible()
    await page.getByRole("button", { name: "Accedi" }).click()
    await expect(page.getByText("Inserisci un indirizzo email valido")).toBeVisible()
    expect(await englishLeft(page)).toEqual([])

    await page.goto("/register")
    await expect(page.getByRole("heading", { level: 1, name: "Registrazione chiusa" })).toBeVisible()
    expect(await englishLeft(page)).toEqual([])

    await page.goto("/questa-pagina-non-esiste")
    await expect(page.getByRole("heading", { name: "Pagina non trovata" })).toBeVisible()
    await expect(page.getByRole("link", { name: "Vai alla home" })).toBeVisible()
    expect(await englishLeft(page)).toEqual([])
  })

  test("signs in, and a delete on a page nobody translated yet is confirmed with the kit's Italian words", async ({ page, isMobile }) => {
    test.skip(!!isMobile, "Dropdown menus tested on desktop only")
    await page.goto("/login?next=%2Fsettings")
    await page.getByLabel("Email").fill("test@example.com")
    await page.getByLabel("Password", { exact: true }).fill("password123")
    await page.getByRole("button", { name: "Accedi" }).click()
    await page.waitForURL("/settings")
    await expect(page.getByRole("heading", { level: 1, name: "Impostazioni" })).toBeVisible()

    // Clients is not translated yet: its words stay English, the shared dialogs' do not.
    await navigateTo(page, "Clienti", "/clients")
    const name = uniqueName("Cliente di prova")
    await page.getByRole("button", { name: "New Client", exact: true }).click()
    const form = page.getByRole("dialog", { name: "New Client" })
    await expect(form.getByRole("button", { name: "Chiudi" })).toBeVisible()
    await form.getByLabel("Name").fill(name)
    await form.getByRole("button", { name: /^create client$/i }).click()
    await expect(form).toBeHidden()

    await page.getByRole("button", { name: `More actions for ${name}` }).click()
    await page.getByRole("menuitem", { name: "Delete Client" }).click()
    const dialog = page.getByRole("alertdialog")
    await expect(dialog.getByRole("button", { name: "Annulla" })).toBeVisible()
    await dialog.getByRole("button", { name: "Elimina" }).click()
    await expect(page.getByText(name)).not.toBeVisible()
  })
})
