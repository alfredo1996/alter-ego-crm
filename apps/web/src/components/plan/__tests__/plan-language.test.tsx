/**
 * The Plan's parts in both languages, on props and a fixed clock (15 Oct 2026): Days by Month with Your time, a phone's
 * budget line, the cliff card, the Runway and its floor dialog, the Quarters, the chart and a contract's remaining lines.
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
import { QuartersSection } from "../quarters-section"
import { RevenueCliffPanel } from "../revenue-cliff-panel"
import { RunwaySection } from "../runway-section"

import type { ProjectionMonth } from "@/lib/projection"
import type { Client, Engagement, Invoice } from "@/types"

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

describe("the cliff card in Italian", () => {
  it("leads with the loss, walks the months down and names the pipeline's share", () => {
    inLanguage(
      "it",
      <RevenueCliffPanel
        cliffs={[{ yearMonth: "2027-02", sources: [{ sourceId: "v", clientName: "Vela", monthlyGrossLost: 1920 }], grossLostPerMonth: 1920, grossRemainingPerMonth: 8660 }]}
        pipelineRecovery={5894}
        levelBefore={11620}
      />,
    )
    const card = screen.getByRole("region", { name: "Quando la fatturazione cala" })
    expect(text(card)).toContain("Da febbraio 2027 fatturi 1.920 € al mese in meno")
    expect(text(card)).toContain("La fatturazione si ferma per Vela. La pipeline ponderata potrebbe recuperare 5.894 € al mese.")
    expect(within(card).getAllByRole("listitem").filter((li) => li.textContent).map((li) => text(li))).toEqual([
      "Gennaio 202711.620 € al mesePrima che la fatturazione si fermi",
      "Febbraio 20278.660 € al mese−1.920 € · Vela, la fatturazione si ferma",
    ])
  })

  it("says when no budget runs out", () => {
    inLanguage("it", <RevenueCliffPanel cliffs={[]} pipelineRecovery={0} levelBefore={null} />)
    expect(screen.getByText("Nessun budget si esaurisce nei prossimi 12 mesi.")).toBeInTheDocument()
  })
})

describe("the Runway in Italian", () => {
  /** 2026-07 (this month, left out) then one month per net. */
  const timeline = (nets: number[]): ProjectionMonth[] =>
    [0, ...nets].map((net, i) => ({
      yearMonth: `2026-${String(7 + i).padStart(2, "0")}`, lines: [], revenue: Math.max(net, 0), costs: Math.max(-net, 0), collaborators: 0, otherCosts: 0,
    }))
  const setup = (o: { start: number; floor: number | null; nets: number[]; held?: number }) => {
    const tl = timeline(o.nets)
    const onSaveFloor = vi.fn().mockResolvedValue(undefined)
    inLanguage(
      "it",
      <RunwaySection
        runway={buildRunway({ start: o.start, floor: o.floor, timeline: tl })}
        horizon={tl.length}
        scenarioLabel="Solo contratti"
        today={new Date(2026, 6, 14)}
        accountCount={2}
        heldDeposits={o.held ?? 0}
        onSaveFloor={onSaveFloor}
      />,
    )
    const card = (label: string) => text(screen.getAllByText(label)[0].parentElement!)
    return { card, onSaveFloor }
  }

  it("runs out: the headline cards, the floor and the deposits in Italian", () => {
    const { card } = setup({ start: 1000, floor: 500, nets: [-300, -300, -300, -300], held: 200 })
    expect(card("Coperta fino a")).toBe("Coperta fino aott 2026Poi nov 2026 andrebbe sotto 0 €, prima del tuo compenso, dell'IVA e delle imposte.")
    expect(card("Liquidità oggi")).toBe("Liquidità oggi1.000 €2 conti della società · 14 lug. Include 200 € di depositi cauzionali degli inquilini che trattieni")
    expect(card("Sotto la tua soglia")).toBe("Sotto la tua sogliaset 2026Primo mese sotto 500 €: il saldo è 400 €.")
  })

  it("writes the chart's axis the Italian way: 1,5k €, not €1.5k", () => {
    setup({ start: 1500, floor: null, nets: [-300, -300, -300, -300] })
    const axis = [...document.querySelectorAll("svg text")].map((el) => text(el as unknown as HTMLElement))
    expect(axis).toContain("1,5k €")
    expect(axis).toContain("0 €")
  })

  it("starts below zero and recovers", () => {
    const { card } = setup({ start: -300, floor: null, nets: [400, 400, 400, -2000] })
    expect(card("Coperta fino a")).toBe("Coperta fino aNon oggiI conti sono 300 € sotto 0 €. Tornano sopra in ago 2026, poi sono coperti fino a ott 2026.")
    expect(card("Sotto la tua soglia")).toBe("Sotto la tua sogliaNessuna sogliaImposta una soglia per vedere il primo mese in cui il saldo scende sotto.")
  })

  it("words the table, the pills, the legend and the note", () => {
    setup({ start: 1000, floor: 500, nets: [-300, -300, -300, -300] })
    const body = text()
    for (const part of [
      "Autonomia di cassa", "Saldo a fine mese", "Linea: saldo a fine mese", "Tratteggio: soglia 500 €", "Quadrato: sotto la soglia", "Croce: sotto 0 €",
      "Oggi", "Netto", "Sotto la tua soglia", "I soldi finiscono", "Mostra 4 mesi", "Il saldo di oggi è quello della Prima nota",
    ]) expect(body).toContain(part)
    fireEvent.click(screen.getByRole("button", { name: /^Soglia/ }))
  })

  it("sets the floor in Italian: the title, the preview and the refusal", () => {
    const { onSaveFloor } = setup({ start: 1000, floor: null, nets: [-300, -300, -300, -300] })
    fireEvent.click(screen.getByRole("button", { name: "Imposta soglia" }))
    const dialog = screen.getByRole("dialog", { name: "Imposta soglia" })
    expect(text(dialog)).toContain("L'autonomia segna il primo mese in cui il saldo scenderebbe sotto questo importo.")
    fireEvent.change(within(dialog).getByLabelText("Soglia"), { target: { value: "500" } })
    expect(text(dialog)).toContain("Con questa soglia: sotto da set 2026 (400 €). I soldi finiscono in nov 2026.")
    fireEvent.change(within(dialog).getByLabelText("Soglia"), { target: { value: "-5" } })
    fireEvent.click(within(dialog).getByRole("button", { name: "Salva" }))
    expect(within(dialog).getByRole("alert")).toHaveTextContent("Inserisci 0 o più, oppure lascia vuoto per nessuna soglia.")
    expect(onSaveFloor).not.toHaveBeenCalled()
    expect(within(dialog).getByRole("button", { name: "Annulla" })).toBeInTheDocument()
  })
})

describe("the Quarters in Italian", () => {
  const invoice = (yearMonth: string, amount: number) =>
    ({ yearMonth, fromMonth: null, amount, clientId: null, engagementId: null, createdAt: new Date("2026-01-01") }) as Invoice
  const plan = (yearMonth: string, revenue: number, costs: number): ProjectionMonth => ({ yearMonth, lines: [], revenue, costs, collaborators: 0, otherCosts: costs })
  const props = {
    today: new Date("2026-10-23T12:00:00"), invoices: [invoice("2026-02", 30000)], engagements: [], timecards: [], expenses: [],
    plan: [plan("2026-10", 15000, 6000), plan("2026-11", 12000, 5000), plan("2026-12", 20000, 7000)],
  }

  it("names the quarters T1 to T4, their spans, statuses and columns", () => {
    inLanguage("it", <QuartersSection {...props} weighted />)
    const rows = within(screen.getByRole("table")).getAllByRole("row").map((r) => text(r))
    expect(rows[0]).toBe("TrimestreRicaviCollaboratoriAltri costiNettoMargine")
    expect(rows.slice(1, 5).map((r) => r.replace(/\d[\d. ]*€.*$/, ""))).toEqual(["T1gen–marChiuso", "T2apr–giuChiuso", "T3lug–setChiuso", "T4ott–dicIn corso"])
    const stat = (label: string) => text(screen.getByText(label).nextElementSibling as HTMLElement)
    expect(stat("T4 · in corso")).toBe("29.000 €")
    expect(stat("Anno finora")).toBe("30.000 €")
    expect(text()).toContain("2026 · IVA esclusa. I mesi pianificati includono la pipeline ponderata. Solo flusso di cassa: niente compenso, niente imposte.")
    expect(screen.getByRole("region", { name: "Trimestri del 2026" })).toBeInTheDocument()
  })

  it("opens a quarter to its months: the month, where its figure comes from, and the plan beside it", () => {
    inLanguage("it", <QuartersSection {...props} />)
    fireEvent.click(within(screen.getByRole("table")).getByRole("button", { name: /^T1/ }))
    expect(within(screen.getByRole("table")).getByRole("rowheader", { name: "gennaio · fatturato" })).toBeInTheDocument()
  })
})

describe("the chart and the remaining lines in Italian", () => {
  it("says an empty projection in Italian and titles its bars with a localized month", () => {
    const { unmount } = inLanguage("it", <ProjectionChart timeline={[]} />)
    expect(screen.getByText("Nessun dato. Assegna giorni ai clienti per vedere la proiezione.")).toBeInTheDocument()
    unmount()
    inLanguage("it", <ProjectionChart timeline={[{ yearMonth: "2026-11", lines: [], revenue: 12000, costs: 5000, collaborators: 0, otherCosts: 5000 }]} />)
    expect(screen.getByText("Proiezione mensile")).toBeInTheDocument()
    expect(screen.getByText("L'intera barra è il lordo")).toBeInTheDocument()
    expect(text(document.querySelector("svg title") as unknown as HTMLElement)).toBe("nov 2026: 12.000 € lordo, 5.000 € costi, 7.000 € netto")
  })

  it.each([
    ["it", ["3k €", "2k €", "1k €", "0 €"]],
    ["en", ["€3k", "€2k", "€1k", "€0"]],
  ] as const)("writes the projection chart's axis the %s way", (language, expected) => {
    inLanguage(language, <ProjectionChart timeline={[{ yearMonth: "2026-11", lines: [], revenue: 3000, costs: 1000, collaborators: 0, otherCosts: 1000 }]} />)
    const axis = [...document.querySelectorAll("svg text")].map((el) => text(el as unknown as HTMLElement))
    expect(axis).toEqual(expect.arrayContaining([...expected]))
  })

  it.each([
    ["it", { hours: 103 }, "3 h oltre il budget su 100", "103 usate · 0 pianificate"],
    ["it", { hours: 40 }, "Residuo 60 h su 100", "40 usate · 0 pianificate"],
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
    ["it", 5, "Residuo 3 gg su 20", "12 usati · 5 pianificati", "text-foreground"],
    ["it", 10, "2 gg oltre il piano su 20", "12 usati · 10 pianificati", "text-danger"],
    ["en", 5, "3 d left of 20", "12 spent · 5 planned", "text-foreground"],
  ] as const)("a day contract in %s with %s d planned ahead reads %s", (language, planned, first, second, color) => {
    inLanguage(
      language,
      <ContractRemainingLines unit="day" today="2026-10-19" engagement={{ id: "e1", contractedDays: 20 }} timecards={[{ engagementId: "e1", date: "2026-10-05", hours: 96 }]} cells={[{ yearMonth: "2026-11", plannedDays: planned }]} allocations={[{ engagementId: "e1", yearMonth: "2026-11" }]} />,
    )
    const lines = [...document.querySelectorAll("div[title]")]
    expect(lines.map((l) => text(l as HTMLElement))).toEqual([first, second])
    expect(lines[0].querySelector("span")!.className).toContain(color)
  })
})
