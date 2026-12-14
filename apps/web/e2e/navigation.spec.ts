import { test, expect } from "./fixtures"
import { revealLink } from "./helpers/demo"
import { signIn, navigateTo } from "./helpers/test-utils"

test.describe("Navigation", () => {
  test.beforeEach(async ({ page }) => {
    await signIn(page)
  })

  // #109: a scroll past either end stops there; the page, and the sticky sidebar with it, never bounces back.
  test("the page and the sidebar's links do not bounce at their ends", async ({ page, isMobile }) => {
    const overscroll = (selector: string) => page.locator(selector).first().evaluate((el) => getComputedStyle(el).overscrollBehaviorY)
    expect(await overscroll("html")).toBe("none")
    expect(await overscroll("body")).toBe("none")
    // Only the vertical axis: the horizontal one is the browser's swipe back and forward.
    expect(await page.locator("html").evaluate((el) => getComputedStyle(el).overscrollBehaviorX)).toBe("auto")
    if (!isMobile) expect(await overscroll("aside nav > div")).toBe("none")
  })

  test("sidebar links navigate correctly", async ({ page, isMobile }) => {
    test.skip(!!isMobile, "Sidebar is hidden on mobile")

    const links = [
      { name: "Clients", url: "/clients" },
      { name: "Invoices", url: "/invoices" },
      { name: "Cash Book", url: "/cash-book" },
      { name: "Settings", url: "/settings" },
      { name: "Pipeline", url: "/pipeline" },
    ]

    for (const link of links) {
      await (await revealLink(page.locator("aside"), link.name, true)).click()
      await expect(page).toHaveURL(link.url)
    }
  })

  // Personal Finance leads the sidebar. Only the current page's group is open, so each link is revealed first.
  test("Personal Finance's links open its pages", async ({ page, isMobile }) => {
    test.skip(!!isMobile, "Sidebar is hidden on mobile")

    for (const [name, url] of [
      ["Dashboard", "/dashboard"],
      ["Accounts", "/accounts"],
      ["Transactions", "/transactions"],
      ["Categories", "/categories"],
      ["Budgets", "/budgets"],
      ["Goals", "/goals"],
      ["Recurring", "/recurring"],
      ["Reports", "/reports"],
    ] as const) {
      await (await revealLink(page.locator("aside"), name, true)).click()
      await expect(page).toHaveURL(url)
      await expect(page.getByRole("heading", { name, level: 1 })).toBeVisible()
    }
  })

  test("collapsed, an area's icon opens its menu and a page in it opens", async ({ page, isMobile }) => {
    test.skip(!!isMobile, "The sidebar is hidden on mobile")

    const nav = page.getByRole("navigation", { name: "Main" })
    await page.getByRole("button", { name: "Collapse sidebar" }).click()
    await expect(nav.getByRole("link", { name: "Clients", exact: true })).toHaveCount(0)
    await expect(nav.getByRole("link", { name: "Rent", exact: true })).toHaveAttribute("href", "/rent")
    await nav.getByRole("button", { name: "Consulting" }).click()
    await page.getByRole("menuitem", { name: "Clients", exact: true }).click()
    await expect(page).toHaveURL("/clients")
    await expect(nav.getByRole("button", { name: "Consulting" })).toBeVisible()
  })

  test("only the current page's group is open, and a heading opens the other in place", async ({ page, isMobile }) => {
    test.skip(!!isMobile, "The sheet's headings are covered in mobile.spec.ts")

    const nav = page.getByRole("navigation", { name: "Main" })
    await navigateTo(page, "Clients", "/clients")
    await expect(nav.getByRole("button", { name: "Consulting" })).toHaveAttribute("aria-expanded", "true")
    await expect(nav.getByRole("link", { name: "Invoices", exact: true })).toHaveCount(0)

    await nav.getByRole("button", { name: "Accounting" }).click()
    await expect(page).toHaveURL("/clients")
    await expect(nav.getByRole("link", { name: "Invoices", exact: true })).toBeVisible()
    await expect(nav.getByRole("link", { name: "Clients", exact: true })).toHaveCount(0)

    await nav.getByRole("link", { name: "Invoices", exact: true }).click()
    await expect(page).toHaveURL("/invoices")
    await expect(nav.getByRole("button", { name: "Accounting" })).toHaveAttribute("aria-expanded", "true")

    // Four groups, one open: Rent is a heading after Accounting, and opening it closes Accounting's.
    await expect(nav.getByRole("button", { name: "Rent" })).toHaveAttribute("aria-expanded", "false")
    await nav.getByRole("button", { name: "Rent" }).click()
    await expect(nav.getByRole("link", { name: "Rent", exact: true })).toBeVisible()
    await expect(nav.getByRole("link", { name: "Invoices", exact: true })).toHaveCount(0)
    await expect(page).toHaveURL("/invoices")

    // Back to the page where a heading was pressed: its own group, not the picked one.
    await page.goBack()
    await expect(page).toHaveURL("/clients")
    await expect(nav.getByRole("button", { name: "Consulting" })).toHaveAttribute("aria-expanded", "true")
    await expect(nav.getByRole("link", { name: "Clients", exact: true })).toBeVisible()
  })

  // next/font's variables must sit on <html>: on <body> the preflight's html font-family found
  // no --font-geist-sans and fell back to system-ui, so the page text was never Geist.
  test("the page text is set in Geist, and code in Geist Mono", async ({ page }) => {
    const family = (selector: string) =>
      page.evaluate((s) => {
        const el = document.body.appendChild(document.createElement(s))
        const f = getComputedStyle(el).fontFamily
        el.remove()
        return f
      }, selector)
    expect(await page.evaluate(() => getComputedStyle(document.body).fontFamily)).toMatch(/^"?Geist"?,/)
    expect(await family("code")).toMatch(/^"?Geist Mono"?,/)
  })

  test("mobile nav opens and navigates", async ({ page, isMobile }) => {
    test.skip(!isMobile, "Mobile nav only visible on mobile")

    await navigateTo(page, "Clients", "/clients")
    await expect(page).toHaveURL("/clients")
  })

  test("mobile nav opens a Personal Finance page", async ({ page, isMobile }) => {
    test.skip(!isMobile, "Mobile nav only visible on mobile")

    await navigateTo(page, "Accounts", "/accounts")
    await expect(page.getByRole("heading", { name: "Accounts", level: 1 })).toBeVisible()
  })
})
