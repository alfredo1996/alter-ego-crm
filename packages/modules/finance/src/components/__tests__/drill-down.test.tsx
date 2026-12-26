import { render, screen } from "@testing-library/react"
import { describe, expect, it, vi } from "vitest"

import { BudgetCard } from "../budgets/budget-card"
import { CategoryList } from "../categories/category-list"
import { BudgetsAtRiskWidget } from "../dashboard/budgets-at-risk-widget"
import { MonthlySummaryCard } from "../dashboard/monthly-summary-card"
import { SpendingByCategoryCard } from "../dashboard/spending-by-category-card"
import { BudgetsCard } from "../reports/budgets-card"
import { TopTransactionsTable } from "../reports/top-transactions-table"
import { WhereItWentCard } from "../reports/where-it-went-card"

import type { BudgetWithSpending, Category, CategorySpending, Transaction } from "../../types"

const format = (n: number) => `€${n.toFixed(2)}`
const noop = vi.fn()
const october = { from: new Date(2026, 9, 1), to: new Date(2026, 9, 31, 23, 59, 59) }
const OCTOBER = "dateFrom=2026-10-01&dateTo=2026-10-31"
const groceries = { id: "c1", name: "Groceries", color: "#e69f00", group: "food", isDefault: false, userId: "u" } as Category
const spending = (categoryId: string, categoryName: string, amount: number) =>
  ({ categoryId, categoryName, categoryIcon: "", categoryColor: "#000", amount, percentage: 10 }) as CategorySpending

const dashboard = (categoryId: string) => (
  <SpendingByCategoryCard categorySpending={[spending(categoryId, "Groceries", 40)]} categories={[groceries]} period="October" range={october} format={format} />
)
const list = (amount: number | undefined) => (
  <CategoryList
    groups={[{ group: "food", label: "Food", roots: [{ category: groceries, children: [] }], count: 1, total: amount ?? 0 }]}
    spend={amount === undefined ? new Map() : new Map([["c1", amount]])}
    range={october}
    formatOut={format}
    onEdit={noop}
    onDelete={noop}
    onReset={noop}
  />
)
const oneBudget = (over: Partial<BudgetWithSpending> = {}) =>
  ({ id: "b1", name: "Groceries", categoryId: "c1", period: "monthly", currency: "EUR", spent: 40, effectiveAmount: 100, remaining: 60, percentage: 40, rolloverAmount: 0, ...over }) as BudgetWithSpending
const budget = (over: Partial<BudgetWithSpending>) => (
  <BudgetCard
    budget={oneBudget(over)}
    categories={[groceries]}
    format={format}
    onEdit={noop}
    onDelete={noop}
  />
)
const report = (categoryId: string, accountIds?: string[]) => (
  <WhereItWentCard data={[spending(categoryId, "Groceries", 40)]} period="October 2026" range={october} accountIds={accountIds} format={format} />
)
const folded = <WhereItWentCard data={[...["c1", "c2", "c3", "c4", "c5"].map((id) => spending(id, id, 40)), spending("c9", "Small", 1)]} period="October 2026" range={october} format={format} />
const open = (filters: { accountIds?: string[]; categoryIds?: string[] }) => (
  <TopTransactionsTable
    transactions={[{ id: "t1", accountId: "a1", type: "expense", amount: 40, currency: "EUR", description: "Shop", date: october.from, categoryId: "c1" } as Transaction]}
    categories={[groceries]}
    accounts={[]}
    format={format}
    period="October 2026"
    range={october}
    filters={filters}
    totalExpenses={40}
  />
)

// A budget's period is the running one.
const now = new Date()
const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`
const month = `dateFrom=${iso(new Date(now.getFullYear(), now.getMonth(), 1))}&dateTo=${iso(new Date(now.getFullYear(), now.getMonth() + 1, 0))}`
const year = `dateFrom=${now.getFullYear()}-01-01&dateTo=${now.getFullYear()}-12-31`

describe("the transactions behind a figure", () => {
  it.each([
    { row: "a Dashboard category", ui: dashboard("c1"), name: /Groceries/, href: `categoryId=c1&type=expense&${OCTOBER}` },
    { row: "the Dashboard's Uncategorized", ui: dashboard("uncategorized"), name: /Groceries/, href: `uncategorized=true&type=expense&${OCTOBER}` },
    { row: "a category with a month amount", ui: list(40), name: "Groceries", href: `categoryId=c1&type=expense&${OCTOBER}` },
    { row: "an unused category (its history)", ui: list(undefined), name: "Groceries", href: "categoryId=c1" },
    { row: "a monthly budget", ui: budget({}), name: "Groceries", href: `categoryId=c1&type=expense&${month}` },
    { row: "a yearly budget", ui: budget({ period: "yearly" }), name: "Groceries", href: `categoryId=c1&type=expense&${year}` },
    { row: "a budget on all expenses", ui: budget({ categoryId: null }), name: "Groceries", href: `type=expense&${month}` },
    { row: "a budget in the Dashboard's widget", ui: <BudgetsAtRiskWidget budgets={[oneBudget()]} format={format} />, name: "Groceries", href: `categoryId=c1&type=expense&${month}` },
    { row: "a budget in Reports", ui: <BudgetsCard budgets={[oneBudget({ period: "yearly" })]} currency="EUR" format={format} />, name: "Groceries", href: `categoryId=c1&type=expense&${year}` },
    { row: "the Dashboard's This month out", ui: <MonthlySummaryCard netWorth={0} totalAssets={0} totalLiabilities={0} monthlyIncome={0} monthlyExpenses={40} monthlySavingsRate={0} format={format} />, name: "This month out −€40.00", href: `type=expense&${month}` },
    { row: "a report category", ui: report("c1"), name: /Groceries/, href: `categoryId=c1&type=expense&${OCTOBER}` },
    { row: "a report category, one account", ui: report("c1", ["a1"]), name: /Groceries/, href: `categoryId=c1&accountId=a1&type=expense&${OCTOBER}` },
    { row: "a report category, two accounts", ui: report("c1", ["a1", "a2"]), name: /Groceries/, href: `categoryId=c1&type=expense&${OCTOBER}` },
    { row: "a report's Uncategorized", ui: report("uncategorized"), name: /Groceries/, href: `uncategorized=true&type=expense&${OCTOBER}` },
    { row: "a report category folded under Everything else", ui: folded, name: /Small/, href: `categoryId=c9&type=expense&${OCTOBER}` },
    { row: "Open in Transactions", ui: open({}), name: "Open in Transactions", href: `type=expense&${OCTOBER}` },
    { row: "Open in Transactions, one account", ui: open({ accountIds: ["a1"] }), name: "Open in Transactions", href: `accountId=a1&type=expense&${OCTOBER}` },
    { row: "Open in Transactions, one category", ui: open({ categoryIds: ["c1"] }), name: "Open in Transactions", href: `categoryId=c1&type=expense&${OCTOBER}` },
    { row: "Open in Transactions, one of each", ui: open({ accountIds: ["a1"], categoryIds: ["c1"] }), name: "Open in Transactions", href: `categoryId=c1&accountId=a1&type=expense&${OCTOBER}` },
    { row: "Open in Transactions, several of each", ui: open({ accountIds: ["a1", "a2"], categoryIds: ["c1", "c2"] }), name: "Open in Transactions", href: `type=expense&${OCTOBER}` },
  ])("$row", ({ ui, name, href }) => {
    render(ui)
    expect(screen.getByRole("link", { name })).toHaveAttribute("href", `/transactions?${href}`)
  })
})
