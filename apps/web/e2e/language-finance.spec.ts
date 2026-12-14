import { test, expect } from "./fixtures"
import { englishLeft } from "./helpers/no-english"
import { navigateTo, signIn, uniqueName } from "./helpers/test-utils"

import type { BackendAdapter } from "@/lib/backend"
import type { Page } from "@playwright/test"

type MockWindow = Window & { __mockBackend?: BackendAdapter }

// An Italian browser, and the language setting left on its default (Browser).
test.use({ locale: "it-IT" })

/** The Personal Finance pages: the sidebar link, the route and the h1. */
const PAGES = [
  { name: "Dashboard", path: "/dashboard" },
  { name: "Conti", path: "/accounts" },
  { name: "Transazioni", path: "/transactions" },
  { name: "Categorie", path: "/categories" },
  { name: "Budget", path: "/budgets" },
  { name: "Obiettivi", path: "/goals" },
  { name: "Ricorrenti", path: "/recurring" },
  { name: "Report", path: "/reports" },
]

// A chart axis tick ("$1.5K"): the kernel writes it in English digits on purpose, so an axis never reads "4 Tsd. €".
const AXIS_TICK = /^[$€]?\d+(\.\d)?K$/

/** An account with an income and an expense this month, a budget, a goal and a recurring charge. */
async function seed(page: Page, o: { account: string; goal: string; budget: string; rule: string; expense: string }) {
  await page.evaluate(async (o) => {
    const backend = (window as MockWindow).__mockBackend
    if (!backend) throw new Error("window.__mockBackend is missing: the e2e server must run the mock backend")
    const user = await backend.auth.getCurrentUser()
    if (!user) throw new Error("not signed in")
    const db = backend.db
    const date = new Date()
    date.setDate(1)
    const acc = await db.createAccount(user.id, { name: o.account, type: "checking", currency: "EUR", balance: 1000 })
    await db.createTransaction(user.id, { accountId: acc.id, type: "income", amount: 2000, currency: "EUR", description: "Stipendio", date })
    await db.createTransaction(user.id, { accountId: acc.id, type: "expense", amount: 40, currency: "EUR", description: o.expense, date })
    await db.createBudget(user.id, { name: o.budget, amount: 100, currency: "EUR", period: "monthly" } as never)
    const goal = await db.createSavingsGoal(user.id, { name: o.goal, targetAmount: 500, currency: "EUR", icon: "🎯", color: "#6366f1" } as never)
    await db.updateSavingsGoal(user.id, goal.id, { currentAmount: 100 })
    await db.createRecurringTransaction(user.id, {
      accountId: acc.id, type: "expense", amount: 30, currency: "EUR", description: o.rule, frequency: "monthly", interval: 1, startDate: date, nextDueDate: date, isActive: true,
    } as never)
  }, o)
}

test.describe("Italiano: Finanze personali", () => {
  test("every page keeps no English literal, with data", async ({ page, isMobile }) => {
    test.skip(!!isMobile, "The sidebar's links are checked on desktop")
    const o = { account: uniqueName("Conto Rossi"), goal: uniqueName("Vacanza"), budget: uniqueName("Spesa"), rule: uniqueName("Palestra"), expense: uniqueName("Caffe") }
    // USD and EUR: currency codes, which the page shows as they are and Intl writes after the figure in Italian ("40,00 USD").
    const own = [...Object.values(o), "Stipendio", "USD", "EUR"].sort((a, b) => b.length - a.length)
    await signIn(page)
    await seed(page, o)
    for (const p of PAGES) {
      await navigateTo(page, p.name, p.path)
      await expect(page.getByRole("heading", { level: 1, name: p.name })).toBeVisible()
      expect((await englishLeft(page, own)).filter((r) => !AXIS_TICK.test(r)), p.name).toEqual([])
    }
  })

  test("a budget is created and a transaction dialog opens in Italian", async ({ page, isMobile }) => {
    test.skip(!!isMobile, "The flow is checked on desktop")
    const o = { account: uniqueName("Conto Bianchi"), goal: uniqueName("Moto"), budget: uniqueName("Svago"), rule: uniqueName("Rivista"), expense: uniqueName("Pizza") }
    const own = [...Object.values(o), "USD", "EUR"].sort((a, b) => b.length - a.length)
    await signIn(page)
    await seed(page, o)
    await navigateTo(page, "Budget", "/budgets")
    await page.getByRole("button", { name: "Nuovo budget" }).first().click()
    const dialog = page.getByRole("dialog", { name: "Nuovo budget" })
    await expect(dialog).toBeVisible()
    expect(await englishLeft(page, own), "the budget dialog").toEqual([])
    await page.keyboard.press("Escape")
    await expect(dialog).toBeHidden()

    await navigateTo(page, "Transazioni", "/transactions")
    await page.getByRole("button", { name: "Nuova transazione" }).first().click()
    await expect(page.getByRole("dialog", { name: "Nuova transazione" })).toBeVisible()
    expect(await englishLeft(page, own), "the transaction dialog").toEqual([])
  })
})
