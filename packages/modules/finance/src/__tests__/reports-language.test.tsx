/**
 * Reports in both languages: the heading, the period and filter controls, the figures with their sentences, the
 * charts' names, Where It Went, Top Expenses, Budgets and Net Worth; and the sentences the report helpers write.
 */
import { cleanup, fireEvent, screen, within } from "@testing-library/react"
import { createTranslator } from "next-intl"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { clearMockFinance, mockFinance } from "../adapter-mock"
import { ReportsShell } from "../components/reports/reports-shell"
import { deltaText, getComparisonPeriod, netDetail, periodEyebrow, periodLabel, periodSubtitle } from "../hooks/use-reports"
import english from "../messages/en.json"
import italian from "../messages/it.json"
import { plain, showIn } from "./helpers/language"

import type { AnalysisPeriod } from "../types"

const toast = vi.fn()
vi.mock("@alter-ego/ui/use-toast", () => ({ useToast: () => ({ toast }), toast: (...a: unknown[]) => toast(...a) }))
vi.mock("../host", async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  useAuth: () => ({ user: { id: "u1", displayName: "Elena" } }),
  getBackend: () => ({ db: mockFinance }),
}))
vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: vi.fn(), push: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
  usePathname: () => "/reports",
}))

beforeEach(() => {
  localStorage.clear()
  clearMockFinance()
})
afterEach(cleanup)

const leaf = (text: string) =>
  screen.queryAllByText((_, el) => plain(Array.from(el?.childNodes ?? []).filter((n) => n.nodeType === 3).map((n) => n.textContent).join("")).includes(text))

const sayIn = (lang: "en" | "it") =>
  createTranslator({ locale: lang, messages: lang === "en" ? english : italian, namespace: "finance" }) as unknown as Parameters<typeof periodLabel>[1]

describe("the sentences the report helpers write", () => {
  const month: AnalysisPeriod = { mode: "monthly", year: 2026, month: 10 }
  const custom: AnalysisPeriod = { mode: "custom", from: new Date(2026, 9, 1), to: new Date(2026, 9, 31) }
  const eur = (n: number) => `€${n.toFixed(2)}`
  it.each([
    { lang: "it" as const, label: ["ottobre 2026", "2026", "gli ultimi 12 mesi", "gli ultimi 3 mesi", "dal 1 ott 2026 al 31 ott 2026"], sub: "Dove sono andati i tuoi soldi: ottobre 2026", eyebrow: ["ottobre finora", "settembre 2026", "2026 finora", "Gli ultimi 12 mesi"], delta: ["€94.10 in meno rispetto al 15 settembre", "€500.00 in più rispetto al 15 settembre", "Uguale al 15 settembre", "Nessun dato precedente"], net: ["Niente registrato in questo periodo", "Hai speso €1488.93 più di quanto hai incassato", "Hai tenuto il 47,8% di quanto è entrato"] },
    { lang: "en" as const, label: ["October 2026", "2026", "the last 12 months", "the last 3 months", "1 Oct 2026 to 31 Oct 2026"], sub: "Where your money went in October 2026", eyebrow: ["October so far", "September 2026", "2026 so far", "The last 12 months"], delta: ["€94.10 less than by 15 September", "€500.00 more than by 15 September", "Same as by 15 September", "No prior data"], net: ["Nothing recorded in this period", "Spent €1488.93 more than earned", "You kept 47.8% of what came in"] },
  ])("$lang", ({ lang, label, sub, eyebrow, delta, net }) => {
    showIn(lang, <p />)
    const t = sayIn(lang)
    const oct15 = new Date(2026, 9, 15)
    expect([month, { mode: "yearly", year: 2026 }, { mode: "last12months" }, { mode: "rolling", months: 3 }, custom].map((p) => periodLabel(p as AnalysisPeriod, t))).toEqual([label[0], label[1], label[2], label[3], label[4]])
    expect(periodSubtitle(month, t)).toBe(sub)
    expect([month, { mode: "monthly", year: 2026, month: 9 }, { mode: "yearly", year: 2026 }, { mode: "last12months" }].map((p) => periodEyebrow(p as AnalysisPeriod, t, oct15))).toEqual(eyebrow)
    const since = getComparisonPeriod(month, "previous", t, oct15)!.label
    expect(since).toBe(lang === "it" ? "al 15 settembre" : "by 15 September")
    expect([getComparisonPeriod({ mode: "monthly", year: 2026, month: 9 }, "previous", t, oct15)!.label, getComparisonPeriod({ mode: "yearly", year: 2025 }, "previous", t, oct15)!.label]).toEqual(
      lang === "it" ? ["a agosto 2026", "al 2024"] : ["August 2026", "2024"],
    )
    expect([deltaText(1488.93, 1583.03, since, eur, t), deltaText(2000, 1500, since, eur, t), deltaText(2850, 2850, since, eur, t), deltaText(100, 0, since, eur, t)]).toEqual(delta)
    expect([netDetail(0, 0, eur, t), netDetail(1000, 2488.93, eur, t), netDetail(2000, 1044, eur, t)]).toEqual(net)
  })
})

describe("Reports", () => {
  async function seed() {
    const acc = await mockFinance.createAccount("u1", { name: "Everyday", type: "checking", currency: "USD", balance: 1000 })
    const now = new Date()
    const when = new Date(now.getFullYear(), now.getMonth(), 1, 12)
    await mockFinance.createTransaction("u1", { accountId: acc.id, type: "income", amount: 2000, currency: "USD", description: "Pay", date: when })
    await mockFinance.createTransaction("u1", { accountId: acc.id, type: "expense", amount: 40, currency: "USD", description: "Beans", date: when })
    await mockFinance.createBudget("u1", { name: "Groceries", amount: 100, currency: "USD", period: "monthly" })
  }

  it.each([
    {
      lang: "it" as const, title: "Report", sub: /^Dove sono andati i tuoi soldi: /,
      words: ["Entrate e uscite", "Dove sono andati", "Spese principali", "Patrimonio netto", "Budget del periodo", "Entrate", "Uscite", "Netto", "Hai tenuto il 98,0% di quanto è entrato", "100,0%", "Apri in Transazioni", "Apri Budget", "Quota", "Speso", "Senza categoria", "Mostra"].filter((w) => w !== "Mostra"),
      controls: ["Tipo di periodo", "Conti", "Categorie", "Confronta"], gone: ["In and Out", "Where It Went", "Top Expenses", "Net Worth", "Money in", "Money out", "You kept", "Open in Transactions", "Uncategorized"],
      note: /Gli addebiti ricorrenti che sembrano abbonamenti/, group: "Periodo e filtri del report",
    },
    {
      lang: "en" as const, title: "Reports", sub: /^Where your money went in /,
      words: ["In and Out", "Where It Went", "Top Expenses", "Net Worth", "Budgets This Period", "Money in", "Money out", "Net", "You kept 98.0% of what came in", "100.0%", "Open in Transactions", "Open Budgets", "Share", "Spent", "Uncategorized"],
      controls: ["Period type", "Accounts", "Categories", "Compare"], gone: ["Entrate e uscite", "Dove sono andati", "Patrimonio netto"],
      note: /Repeating charges that look like subscriptions/, group: "Report period and filters",
    },
  ])("$lang: the page, its controls and its cards", async ({ lang, title, sub, words, controls, gone, note, group }) => {
    await seed()
    showIn(lang, <ReportsShell />)
    expect(await screen.findByRole("heading", { name: title })).toBeInTheDocument()
    expect(screen.getByText(sub)).toBeInTheDocument()
    expect(screen.getByRole("group", { name: group })).toBeInTheDocument()
    for (const c of controls) expect(screen.queryAllByRole("combobox", { name: new RegExp(`^${c}`) }).length + screen.queryAllByRole("button", { name: new RegExp(`^${c}`) }).length, c).toBeGreaterThan(0)
    for (const w of words) expect(leaf(w).length + screen.queryAllByRole("link", { name: w }).length + screen.queryAllByRole("heading", { name: w }).length, w).toBeGreaterThan(0)
    expect(screen.getByText(note)).toBeInTheDocument()
    for (const g of gone) expect(leaf(g), g).toHaveLength(0)
    expect(screen.getByRole("img", { name: lang === "it" ? /^Entrate e uscite per mese\. / : /^Money in and out by month\. / })).toBeInTheDocument()
  })

  it("Italian: the period types, the table view and the filter popovers", async () => {
    await seed()
    showIn("it", <ReportsShell />)
    fireEvent.click(await screen.findByRole("radio", { name: "Tabella" }).catch(() => screen.findByRole("button", { name: "Tabella" })))
    const table = await screen.findByRole("table", { name: "Entrate e uscite per mese" })
    for (const h of ["Mese", "Entrate", "Uscite", "Netto"]) expect(within(table).getByRole("columnheader", { name: h })).toBeInTheDocument()
    fireEvent.click(screen.getByRole("combobox", { name: "Conti" }))
    expect(await screen.findByPlaceholderText("Cerca conti...")).toBeInTheDocument()
    expect(screen.getAllByText("Everyday").length).toBeGreaterThan(0)
  })
})
