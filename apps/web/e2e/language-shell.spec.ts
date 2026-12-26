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

  test("signs in, and a delete is confirmed with the kit's Italian words", async ({ page, isMobile }) => {
    test.skip(!!isMobile, "Dropdown menus tested on desktop only")
    await page.goto("/login?next=%2Fsettings")
    await page.getByLabel("Email").fill("test@example.com")
    await page.getByLabel("Password", { exact: true }).fill("password123")
    await page.getByRole("button", { name: "Accedi" }).click()
    await page.waitForURL("/settings")
    await expect(page.getByRole("heading", { level: 1, name: "Impostazioni" })).toBeVisible()

    await navigateTo(page, "Clienti", "/clients")
    const name = uniqueName("Cliente di prova")
    await page.getByRole("button", { name: "Nuovo cliente", exact: true }).click()
    const form = page.getByRole("dialog", { name: "Nuovo cliente" })
    await expect(form.getByRole("button", { name: "Chiudi" })).toBeVisible()
    await form.getByLabel("Nome", { exact: true }).fill(name)
    await form.getByRole("button", { name: "Crea cliente" }).click()
    await expect(form).toBeHidden()
    // A new client opens on its page: the delete is on the list's card.
    await expect(page.getByRole("heading", { level: 1, name })).toBeVisible()
    await navigateTo(page, "Clienti", "/clients")

    const rowActions = page.getByRole("button", { name: /^Altre azioni per / })
    await expect(rowActions.first()).toBeVisible()
    const rows = await rowActions.count()
    await page.getByRole("button", { name: `Altre azioni per ${name}` }).click()
    await page.getByRole("menuitem", { name: "Elimina cliente" }).click()
    const dialog = page.getByRole("alertdialog")
    await expect(dialog.getByRole("button", { name: "Annulla" })).toBeVisible()
    await dialog.getByRole("button", { name: "Elimina" }).click()
    // The list is one row shorter: a positive end state, not an absence.
    await expect(rowActions).toHaveCount(rows - 1)
  })

  test("the OAuth consent keeps no English literal once signed in", async ({ page }) => {
    // The mock registers no connector, so the page ends on its refusal: the words the signed-in consent screen can show here.
    const consent =
      "/oauth/authorize?client_id=c1&response_type=code&code_challenge=abc&code_challenge_method=S256&state=s" +
      `&redirect_uri=${encodeURIComponent("https://claude.ai/cb")}`
    await page.goto(`/login?next=${encodeURIComponent(consent)}`)
    await page.getByLabel("Email").fill("test@example.com")
    await page.getByLabel("Password", { exact: true }).fill("password123")
    await page.getByRole("button", { name: "Accedi" }).click()
    await expect(page.getByText("L'indirizzo di ritorno di questo connettore non è registrato.")).toBeVisible()
    await expect(page.getByRole("heading", { level: 1, name: "Autorizza il connettore" })).toBeVisible()
    expect(await englishLeft(page)).toEqual([])
  })

  // The error pages ((app)/error.tsx, (auth)/error.tsx) need a render that throws, which no route does in the mock
  // build: italian-frame.test.tsx renders both under each language instead.
})
