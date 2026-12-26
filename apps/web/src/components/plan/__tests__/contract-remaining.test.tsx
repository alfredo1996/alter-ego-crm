import { render, screen } from "@testing-library/react"
import { describe, expect, it } from "vitest"

import { ContractRemainingLines } from "../contract-remaining"

const props = { cells: [], today: "2026-10-19" }
const card = (hours: number) => [{ engagementId: "e1", date: "2026-10-05", hours }]

describe("ContractRemainingLines", () => {
  it("an hourly contract worked beyond its budget reads 3 h over budget of 100, and no plan reads 103 spent · 0 planned", () => {
    render(<ContractRemainingLines {...props} unit="hour" engagement={{ id: "e1", contractedDays: 12.5 }} timecards={card(103)} />)
    expect(screen.getByText(/3 h over budget/).parentElement?.textContent).toBe("3 h over budget of 100")
    expect(screen.getByText(/3 h over budget/).className).toContain("text-danger")
    expect(screen.getByText("103 spent · 0 planned")).toBeTruthy()
  })

  it("within the budget it still reads left of", () => {
    render(<ContractRemainingLines {...props} unit="hour" engagement={{ id: "e1", contractedDays: 12.5 }} timecards={card(100)} />)
    expect(screen.getByText(/left of 100/)).toBeTruthy()
  })

  it("over budget starts above half a hundredth of a day, as over plan does", () => {
    const day = { ...props, unit: "day" as const, engagement: { id: "e1", contractedDays: 12.5 } }
    const { unmount } = render(<ContractRemainingLines {...day} timecards={card(100.032)} />) // 0.004 d over
    expect(screen.getByText(/left of 12.5/)).toBeTruthy()
    unmount()
    render(<ContractRemainingLines {...day} timecards={card(100.048)} />) // 0.006 d over
    expect(screen.getByText(/0.01 d over budget/)).toBeTruthy()
  })

  // 20 d budget, 12 d (96 h) worked by today, plan ahead typed in November.
  const plan = (days: number) => ({
    ...props,
    unit: "day" as const,
    engagement: { id: "e1", contractedDays: 20 },
    timecards: card(96),
    cells: [{ yearMonth: "2026-11", plannedDays: days }],
    allocations: [{ engagementId: "e1", yearMonth: "2026-11" }],
  })

  const lines = () => [...document.querySelectorAll("div[title]")].map((el) => el.textContent)

  // 20 d, 12 worked: 8 left, whatever is planned. Line 3 is what of them has no month, or what the plan holds too much.
  it.each([
    [5, ["8 d left of 20", "12 spent · 5 planned", "3 d to plan"], "text-foreground"],
    [8, ["8 d left of 20", "12 spent · 8 planned"], "text-foreground"],
    [10, ["8 d left of 20", "12 spent · 10 planned", "2 d over plan"], "text-danger"],
  ])("with %s d planned ahead reads days not worked, then what is to plan", (days, expected, color) => {
    render(<ContractRemainingLines {...plan(days)} />)
    expect(lines()).toEqual(expected)
    expect([...document.querySelectorAll("div[title]")].at(-1)!.querySelector("span")?.className ?? color).toContain(color)
  })

  it("worked past its budget with days still planned says over budget alone", () => {
    render(<ContractRemainingLines {...plan(5)} timecards={card(176)} />)
    expect(lines()).toEqual(["2 d over budget of 20", "22 spent · 5 planned"])
  })

  // 20 d budget, nothing worked: 20.004 d / 20.006 d planned are 0.004 d / 0.006 d over.
  it.each([
    [20.004, ["20 d left of 20", "0 spent · 20 planned"]],
    [20.006, ["20 d left of 20", "0 spent · 20.01 planned", "0.01 d over plan"]],
  ])("a plan ahead of %s d of 20", (days, expected) => {
    render(<ContractRemainingLines {...props} unit="day" engagement={{ id: "e1", contractedDays: 20 }} timecards={[]} cells={[{ yearMonth: "2026-11", plannedDays: days }]} allocations={[{ engagementId: "e1", yearMonth: "2026-11" }]} />)
    expect(lines()).toEqual(expected)
  })
})
