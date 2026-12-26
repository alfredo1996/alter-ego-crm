import { test, expect } from "./fixtures"
import { signIn, navigateTo, uniqueName } from "./helpers/test-utils"

import type { BackendAdapter } from "@/lib/backend"


test.describe("Dashboard", () => {
  test.beforeEach(async ({ page }) => {
    // The default lands on Settings; these specs start on the Dashboard.
    await signIn(page, "/dashboard")
  })

  test("should show dashboard heading", async ({ page }) => {
    await expect(
      page.getByRole("heading", { name: /dashboard/i })
    ).toBeVisible()
  })

  test("should display empty state when no accounts exist", async ({ page }) => {
    await expect(page.getByText(/get started/i)).toBeVisible()
  })

  test("should show account balances after creating an account", async ({ page }) => {
    // Create an account first
    const accountName = uniqueName("DashAccount")
    await navigateTo(page, "Accounts", "/accounts")
    await page.getByRole("button", { name: /new account/i }).click()
    await page.getByLabel("Name").fill(accountName)
    await page.getByLabel("Balance").fill("5000")
    await page.getByRole("button", { name: /create account/i }).click()
    await expect(page.getByText(accountName).first()).toBeVisible()

    // Go back to dashboard
    await navigateTo(page, "Dashboard", "/dashboard")

    // Should show the total balance area (not the empty state)
    await expect(page.getByText("Net worth", { exact: true })).toBeVisible()
  })

  test("should show net worth section when accounts exist", async ({ page }) => {
    const accountName = uniqueName("NetWorthAccount")
    await navigateTo(page, "Accounts", "/accounts")
    await page.getByRole("button", { name: /new account/i }).click()
    await page.getByLabel("Name").fill(accountName)
    await page.getByLabel("Balance").fill("10000")
    await page.getByRole("button", { name: /create account/i }).click()
    await expect(page.getByText(accountName).first()).toBeVisible()

    await navigateTo(page, "Dashboard", "/dashboard")
    await expect(page.getByText(/assets/i).first()).toBeVisible()
    await expect(page.getByText("Net worth", { exact: true }).first()).toBeVisible()
  })

  test("New Transaction adds to Recent Activity, and the account tile opens its page", async ({ page }) => {
    const accountName = uniqueName("TileAccount")
    await page.getByRole("button", { name: "Add Your First Account" }).click()
    await page.getByLabel("Name").fill(accountName)
    await page.getByRole("button", { name: /create account/i }).click()
    await expect(page.getByRole("link", { name: new RegExp(accountName) })).toBeVisible()

    // The header's button on a desktop, the top bar's + on a phone: one of them shows.
    const description = uniqueName("Tile Coffee")
    await page.getByRole("button", { name: "New Transaction" }).click()
    await page.getByLabel("Description").fill(description)
    await page.getByLabel("Amount").fill("4")
    await page.getByRole("button", { name: "Add Transaction" }).click()
    await expect(page.getByRole("dialog")).not.toBeVisible()
    await expect(page.getByRole("region", { name: "Recent Activity" }).getByText(description).locator("visible=true")).toBeVisible()

    await page.getByRole("link", { name: new RegExp(accountName) }).click()
    await expect(page).toHaveURL(/\/accounts\/[^/]+$/)
  })

  test("the Accounts card shows at most six accounts and no New Account tile past six", async ({ page }) => {
    await navigateTo(page, "Accounts", "/accounts")
    for (let n = 1; n <= 7; n++) {
      await page.getByRole("button", { name: /new account/i }).first().click()
      await page.getByLabel("Name").fill(uniqueName(`Cap${n}`))
      await page.getByLabel("Balance").fill(String(n * 100))
      await page.getByRole("button", { name: /create account/i }).click()
      await expect(page.getByRole("dialog")).not.toBeVisible()
    }
    await navigateTo(page, "Dashboard", "/dashboard")
    const card = page.getByRole("region", { name: "Accounts" })
    await expect(card.getByText("7 accounts")).toBeVisible()
    await expect(card.locator('a[href^="/accounts/"]')).toHaveCount(6)
    await expect(card.getByRole("button", { name: "New Account" })).toHaveCount(0)
  })

  test("a split saves only when it adds up, and the categories add up to the month's total", async ({ page }) => {
    await page.getByRole("button", { name: "Add Your First Account" }).click()
    await page.getByLabel("Name").fill(uniqueName("SplitAccount"))
    await page.getByRole("button", { name: /create account/i }).click()

    await page.getByRole("button", { name: "New Transaction" }).click()
    const dialog = page.getByRole("dialog", { name: "New Transaction" })
    await dialog.getByLabel("Description").fill(uniqueName("Split Market"))
    await dialog.getByLabel("Amount").fill("90")
    await dialog.getByRole("button", { name: "Split", exact: true }).click()

    const addRow = async (category: string) => {
      await dialog.getByRole("button", { name: "Add Split" }).click()
      await dialog.getByRole("combobox").filter({ hasText: "Select category..." }).click()
      await page.getByRole("option", { name: category, exact: true }).click()
    }
    await addRow("Groceries")
    await dialog.getByPlaceholder("0.00").nth(1).fill("30")
    await dialog.getByRole("button", { name: "Add Transaction" }).click()
    await expect(dialog.getByRole("alert")).toHaveText("The splits must add up to the amount.")

    // The second row opens on what is left, 60.
    await addRow("Rent")
    await dialog.getByRole("button", { name: "Add Transaction" }).click()
    await expect(dialog).not.toBeVisible()

    await expect(page.getByRole("img", { name: /Spending by category in .*90\.00 in all/ })).toBeVisible()
    await expect(page.getByText("This month out").locator("..")).toContainText("90.00")
  })

  test("should post a bill past its date and show the next one", async ({ page }) => {
    const rule = uniqueName("Phone plan")
    // Seeded from another page: the Dashboard of signIn has already posted the day's bills.
    await navigateTo(page, "Accounts", "/accounts")
    const next = await page.evaluate(async (description) => {
      const backend = (window as Window & { __mockBackend?: BackendAdapter }).__mockBackend
      if (!backend) throw new Error("window.__mockBackend is missing: the e2e server must run the mock backend")
      const user = await backend.auth.getCurrentUser()
      if (!user) throw new Error("not signed in")
      const account = await backend.db.createAccount(user.id, { name: "Bills", type: "checking", currency: "EUR", balance: 1000 })
      const due = new Date()
      due.setDate(due.getDate() - 5)
      await backend.db.createRecurringTransaction(user.id, {
        accountId: account.id, type: "expense", amount: 13, currency: "EUR", description, frequency: "monthly", interval: 1, startDate: due,
      })
      Object.keys(localStorage).filter((key) => key.startsWith("alter-ego-generate-due-")).forEach((key) => localStorage.removeItem(key))
      const next = new Date(due.getFullYear(), due.getMonth() + 1, 1)
      next.setDate(Math.min(due.getDate(), new Date(next.getFullYear(), next.getMonth() + 1, 0).getDate()))
      return `${next.getDate()} ${next.toLocaleString("en-US", { month: "short" })}`
    }, rule)

    await navigateTo(page, "Dashboard", "/dashboard")
    const bills = page.getByRole("region", { name: "Upcoming Bills" })
    await expect(bills.getByText(rule)).toBeVisible()
    await expect(bills.getByText(next).first()).toBeVisible()
    await expect(bills.getByText(/overdue/i)).toHaveCount(0)
    await expect(page.getByText("€987.00").first()).toBeVisible()
  })
})
