import { test, expect } from "./fixtures"
import { signIn, navigateTo } from "./helpers/test-utils"

import type { Page } from "@playwright/test"

/** What a colour token paints, as the browser computes it ("rgb(...)"), for the current theme. */
const token = (page: Page, name: string) =>
  page.evaluate((n) => {
    const probe = document.createElement("span")
    probe.style.color = `hsl(var(${n}))`
    document.body.append(probe)
    const colour = getComputedStyle(probe).color
    probe.remove()
    return colour
  }, name)

test.describe("Colour that means something", () => {
  test.beforeEach(async ({ page }) => {
    await signIn(page)
  })

  test("a dialog on a Rent page wears the Rent colour, and Settings goes back to the indigo", async ({ page }) => {
    await navigateTo(page, "Rent", "/rent")
    await page.getByRole("button", { name: "New Tenant" }).click()
    // The dialog is portalled out of <main>: it follows the page's area through <html>.
    const save = page.getByRole("dialog", { name: "New Tenant" }).getByRole("button", { name: "Save" })
    await expect(save).toHaveCSS("background-color", await token(page, "--area-rent"))
    await page.keyboard.press("Escape")

    const rentPrimary = await token(page, "--primary")
    // The app's mark is the app's, not the area's: the same tile on every page.
    const mark = page.locator("aside [data-brand-mark]")
    const rentMark = await mark.evaluate((el) => getComputedStyle(el).backgroundColor)
    expect(rentMark).not.toBe(await token(page, "--area-rent"))
    await navigateTo(page, "Settings", "/settings")
    await expect(page.locator("html")).not.toHaveAttribute("data-area")
    expect(await token(page, "--primary")).not.toBe(rentPrimary)
    await expect(mark).toHaveCSS("background-color", rentMark)
  })

  test("each sidebar group's heading wears its own area's colour", async ({ page }) => {
    const nav = page.getByRole("navigation")
    for (const [group, area] of [["Consulting", "--area-consulting"], ["Accounting", "--area-accounting"], ["Rent", "--area-rent"]] as const) {
      await expect(nav.getByRole("button", { name: group })).toHaveCSS("color", await token(page, area))
    }
  })
})
