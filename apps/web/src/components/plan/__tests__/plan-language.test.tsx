/**
 * The Plan's parts in both languages, on props and a fixed clock (15 Oct 2026): Days by Month with Your time, a phone's
 * budget line, the floor dialog, the chart and a contract's remaining lines.
 * The English behaviour of each is in its own test file; this checks the words follow the language.
 */
import { fireEvent, render, screen, within } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { LocaleProvider } from "@/components/locale-provider"
import { toRevenueSources } from "@/lib/engagement-burndown"
import { buildRunway } from "@/lib/runway"
import { monthHours, planCells } from "@/lib/timecards"
import { useSettingsStore } from "@/stores/settings-store"

import { ContractRemainingLines } from "../contract-remaining"
import { PlanGrid } from "../plan-grid"
import { ProjectionChart } from "../projection-chart"
import { SetFloorDialog } from "../set-floor-dialog"

import type { Client, Engagement } from "@/types"

beforeEach(() => {
  vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} })
})
afterEach(() => {
  vi.unstubAllGlobals()
  useSettingsStore.setState({ language: "en" })
})

const inLanguage = (language: "en" | "it", ui: React.ReactElement) => {
  useSettingsStore.setState({ language })
  return render(<LocaleProvider>{ui}</LocaleProvider>)
}
/** The words on screen, with the narrow no-break spaces of a formatted amount made plain. */
const text = (el: HTMLElement = document.body) => el.textContent!.replace(/[\u00a0\u202f]/g, " ")

const contract = (id: string, name: string, over: Partial<Engagement> = {}) =>
  ({
    id, userId: "u1", clientId: "c1", name, opportunityId: null, dailyRate: 500, vatApplicable: true, contractedDays: null,
    defaultDaysPerMonth: 10, startMonth: "2026-07", endMonth: null, endDate: null, isActive: true, notes: null, ...over,
  }) as Engagement
const clients = [{ id: "c1", name: "Acme" } as Client]
const months = ["2026-08", "2026-09", "2026-10", "2026-11"]
const tc = (engagementId: string, date: string, hours: number) => ({ engagementId, date, hours })

function grid(engagements: Engagement[], extra: Partial<React.ComponentProps<typeof PlanGrid>> = {}) {
  const rows = toRevenueSources({ engagements, opportunities: [], clients, scenario: "committed" }).map((source, i) => ({
    source, label: `${source.clientName} · ${engagements[i].name}`, end: null,
  }))
  const timecards = [tc("e1", "2026-09-01", 20), tc("e1", "2026-10-01", 88)]
  return (
    <PlanGrid
      rows={rows} cells={planCells(engagements, [], "2026-10")} allocations={[]} hours={monthHours(timecards, "2026-10-15")}
      timecards={timecards} months={months} today="2026-10-15" pending={false} onSet={vi.fn()} onUse={vi.fn()} {...extra}
    />
  )
}
const cap = (yearMonth: string, daysOff: number, reason: "vacation" | "training" | null, allocatedDays = 20) => ({
  yearMonth, daysOff, reason, note: null, availableDays: 22 - daysOff, allocatedDays,
  remaining: 22 - daysOff - allocatedDays, overbooked: allocatedDays > 22 - daysOff,
})

describe("Days by Month in Italian", () => {
  const capacity = [cap("2026-08", 0, null), cap("2026-09", 5, "vacation"), cap("2026-10", 1, "training", 22), cap("2026-11", 0, null)]

  it("words the heading, the headers, the terms line, Your time and its load words", () => {
    inLanguage("it", grid([contract("e1", "Platform", { contractedDays: 80 })], { capacity, onSetTimeOff: vi.fn() }))
    const body = text()
    for (const part of [
      "Giorni per mese", "I giorni che pianifichi di fatturare", "Contratto", "Questo mese", "Totale", "da ott",
      "Fatturazione pianificata", "IVA esclusa, giorni fatturabili", "Il tuo tempo", "Assenze", "giorni in cui non lavorerai",
      "Disponibili", "giorni feriali meno le assenze", "Pianifichi", "ferie", "formazione",
      "Presi dalle ore registrate", "Contratto terminato", "Assenze: scrivi un numero di giorni, vuoto per cancellare",
      "80 giorni",
    ]) expect(body).toContain(part)
    const youPlan = within(screen.getByRole("rowheader", { name: /^Pianifichi/ }).closest("tr")!).getAllByRole("cell").map((c) => text(c))
    expect(youPlan.slice(0, 4)).toEqual(["20" + "2 liberi", "20" + "3 in più", "22" + "1 in più", "20" + "2 liberi"])
    expect(screen.getByRole("button", { name: "Assenze, settembre 2026: 5 giorni, ferie" })).toBeInTheDocument()
    expect(screen.getByRole("button", { name: "Assenze, agosto 2026: nessuna. Clicca per scrivere i giorni di assenza" })).toBeInTheDocument()
  })

  it.each([
    ["it", 1, "1 giorno"],
    ["it", 1.5, "1,5 giorni"],
    ["en", 1, "1 day"],
    ["en", 1.5, "1.5 days"],
  ] as const)("counts the budget in the terms line under %s: %s days is %s", (language, days, line) => {
    inLanguage(language, grid([contract("e1", "Platform", { contractedDays: days })]))
    expect(text()).toMatch(new RegExp(`(^|\\s)${line}(?![a-z])`))
  })

  it("offers Use in the contract's unit, and a cell's name says what is planned", () => {
    inLanguage("it", grid([contract("e1", "Platform")]))
    expect(screen.getByRole("button", { name: /^Usa le ore: Acme · Platform, settembre 2026, 10 gg → 2,5 gg/ })).toBeInTheDocument()
    expect(screen.getByRole("button", { name: "Acme · Platform, ottobre 2026: 10 gg in piano" })).toBeInTheDocument()
  })

  it("names the empty plan in Italian", () => {
    inLanguage("it", grid([]))
    expect(screen.getByText("Nessun contratto attivo")).toBeInTheDocument()
    expect(screen.getByText("Aggiungine uno a un cliente per pianificarne i giorni.")).toBeInTheDocument()
  })

  // A phone's budget line counts the days over in the contract's unit, and the unit agrees at one.
  it.each([
    ["it", 1, "Budget esaurito, 1 giorno in più"],
    ["it", 2, "Budget esaurito, 2 giorni in più"],
    ["en", 1, "Budget used up, 1 day over"],
    ["en", 2, "Budget used up, 2 days over"],
  ] as const)("on a phone under %s a budget %s day(s) over reads %s", (language, over, line) => {
    vi.stubGlobal("matchMedia", () => ({ matches: true, addEventListener: () => {}, removeEventListener: () => {} }))
    // 10 days a month, and the budget holds 10 + 10 + (10 - over) in the first three months of the strip.
    const budget = contract("e1", "Platform", { startMonth: "2026-08", contractedDays: 30 - over })
    inLanguage(language, grid([budget], { months: ["2026-08", "2026-09", "2026-10"] }))
    expect(text()).toContain(line)
  })
})

describe("the floor dialog in Italian", () => {
  it("sets the floor in Italian: the title, the preview and the refusal", () => {
    const timeline = [0, -300, -300, -300, -300].map((net, i) => ({
      yearMonth: `2026-${String(7 + i).padStart(2, "0")}`, lines: [], revenue: Math.max(net, 0), costs: Math.max(-net, 0), collaborators: 0, otherCosts: 0, rent: 0,
    }))
    const onSave = vi.fn().mockResolvedValue(undefined)
    inLanguage("it", <SetFloorDialog open onOpenChange={() => {}} runway={buildRunway({ start: 1000, floor: null, timeline })} onSave={onSave} />)
    const dialog = screen.getByRole("dialog", { name: "Imposta soglia" })
    expect(text(dialog)).toContain("Il grafico del saldo segna il primo mese in cui il saldo scenderebbe sotto questo importo.")
    fireEvent.change(within(dialog).getByLabelText("Soglia"), { target: { value: "500" } })
    expect(text(dialog)).toContain("Con questa soglia: sotto da set 2026 (400 €). I soldi finiscono in nov 2026.")
    fireEvent.change(within(dialog).getByLabelText("Soglia"), { target: { value: "-5" } })
    fireEvent.click(within(dialog).getByRole("button", { name: "Salva" }))
    expect(within(dialog).getByRole("alert")).toHaveTextContent("Inserisci 0 o più, oppure lascia vuoto per nessuna soglia.")
    expect(onSave).not.toHaveBeenCalled()
    expect(within(dialog).getByRole("button", { name: "Annulla" })).toBeInTheDocument()
  })
})

describe("the chart and the remaining lines in Italian", () => {
  it("says an empty projection in Italian and titles its bars with a localized month", () => {
    const { unmount } = inLanguage("it", <ProjectionChart timeline={[]} />)
    expect(screen.getByText("Nessun dato. Assegna giorni ai clienti per vedere la proiezione.")).toBeInTheDocument()
    unmount()
    inLanguage("it", <ProjectionChart timeline={[{ yearMonth: "2026-11", lines: [], revenue: 12000, costs: 5000, collaborators: 0, otherCosts: 5000, rent: 0 }]} />)
    expect(screen.getByText("Soldi in arrivo")).toBeInTheDocument()
    expect(screen.getByText("Netto, dopo collaboratori e altri costi")).toBeInTheDocument()
    expect(text(document.querySelector("svg title") as unknown as HTMLElement)).toBe("nov 2026: 12.000 € fatturato, 5.000 € costi, 7.000 € netto")
  })

  it.each([
    ["it", ["3k €", "2k €", "1k €", "0 €"]],
    ["en", ["€3k", "€2k", "€1k", "€0"]],
  ] as const)("writes the projection chart's axis the %s way", (language, expected) => {
    inLanguage(language, <ProjectionChart timeline={[{ yearMonth: "2026-11", lines: [], revenue: 3000, costs: 1000, collaborators: 0, otherCosts: 1000, rent: 0 }]} />)
    const axis = [...document.querySelectorAll("svg text")].map((el) => text(el as unknown as HTMLElement))
    expect(axis).toEqual(expect.arrayContaining([...expected]))
  })

  it.each([
    ["it", { hours: 103 }, "3 h oltre il budget su 100", "103 usate · 0 pianificate"],
    ["it", { hours: 40 }, "60 h rimaste su 100", "40 usate · 0 pianificate"],
    ["en", { hours: 103 }, "3 h over budget of 100", "103 spent · 0 planned"],
  ] as const)
("a contract worked to %s reads its budget lines under %s", (language, { hours }, first, second) => {
    inLanguage(
      language,
      <ContractRemainingLines unit="hour" cells={[]} today="2026-10-19" engagement={{ id: "e1", contractedDays: 12.5 }} timecards={[{ engagementId: "e1", date: "2026-10-05", hours }]} />,
    )
    expect(text()).toContain(first)
    expect(text()).toContain(second)
  })

  // 20 d budget, 12 d (96 h) worked by today, a plan ahead typed in November.
  it.each([
    ["it", 5, "8 gg rimasti su 20", "12 usati · 5 pianificati", "3 gg da pianificare", "text-foreground"],
    ["it", 10, "8 gg rimasti su 20", "12 usati · 10 pianificati", "2 gg oltre il piano", "text-danger"],
    ["en", 5, "8 d left of 20", "12 spent · 5 planned", "3 d to plan", "text-foreground"],
  ] as const)("a day contract in %s with %s d planned ahead reads %s", (language, planned, first, second, third, color) => {
    inLanguage(
      language,
      <ContractRemainingLines unit="day" today="2026-10-19" engagement={{ id: "e1", contractedDays: 20 }} timecards={[{ engagementId: "e1", date: "2026-10-05", hours: 96 }]} cells={[{ yearMonth: "2026-11", plannedDays: planned }]} allocations={[{ engagementId: "e1", yearMonth: "2026-11" }]} />,
    )
    const lines = [...document.querySelectorAll("div[title]")]
    expect(lines.map((l) => text(l as HTMLElement))).toEqual([first, second, third])
    expect(lines[2].querySelector("span")!.className).toContain(color)
  })
})
