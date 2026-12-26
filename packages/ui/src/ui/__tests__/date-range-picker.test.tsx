import { setAppLanguage } from "@alter-ego/kernel/locale"
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import { afterEach, describe, expect, it, vi } from "vitest"

import { DateRangePicker } from "../date-range-picker"

function phone(on: boolean) {
  vi.spyOn(window, "matchMedia").mockImplementation(
    (query) => ({ matches: on && query === "(max-width: 639px)" }) as MediaQueryList,
  )
}
afterEach(() => {
  vi.restoreAllMocks()
  setAppLanguage("en")
})

describe("DateRangePicker follows the app's language", () => {
  const value = { from: new Date(2026, 11, 4), to: new Date(2026, 11, 20) }
  it.each([
    ["en", "Dec 4, 2026 - Dec 20, 2026", "Go to the Previous Month"],
    ["it", "4 dic 2026 - 20 dic 2026", "Vai al mese precedente"],
  ] as const)("%s: the trigger's dates and the calendar's navigation", (language, trigger, previous) => {
    setAppLanguage(language)
    phone(false)
    render(<DateRangePicker value={value} />)
    const button = screen.getByRole("button", { name: trigger })
    fireEvent.click(button)
    expect(screen.getByRole("button", { name: previous })).toBeInTheDocument()
  })
})

describe("DateRangePicker", () => {
  it("opens one month in a dialog on a phone, and gives focus back to its button", async () => {
    phone(true)
    const onChange = vi.fn()
    render(<DateRangePicker onChange={onChange} placeholder="Filter by date range" />)
    const trigger = screen.getByRole("button", { name: "Filter by date range" })
    fireEvent.click(trigger)

    // A Dialog, not the popover: it has a title and the dialog's Close button.
    const dialog = await screen.findByRole("dialog", { name: "Date Range" })
    expect(within(dialog).getByRole("button", { name: "Close" })).toBeInTheDocument()
    expect(within(dialog).getAllByRole("grid")).toHaveLength(1)

    fireEvent.click(within(dialog).getByRole("button", { name: "Last 7 days" }))
    expect(onChange).toHaveBeenCalledTimes(1)
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument())
    expect(trigger).toHaveFocus()
  })

  it.each([
    ["an outside press", () => fireEvent.pointerDown(document.querySelector("[data-state=open].fixed.inset-0")!)],
    ["Escape", () => fireEvent.keyDown(document.activeElement!, { key: "Escape" })],
  ])("closes the phone's dialog on %s after a day was picked: each pick already applied", async (_, leave) => {
    phone(true)
    render(<DateRangePicker />)
    fireEvent.click(screen.getByRole("button", { name: "Pick a date range" }))
    const dialog = await screen.findByRole("dialog", { name: "Date Range" })
    fireEvent.click(within(dialog).getAllByRole("gridcell")[10]!.querySelector("button")!)
    await act(() => new Promise<void>((done) => setTimeout(done, 0)))
    leave()
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument())
  })

  it("keeps the popover beside the trigger on a wider screen, with two months", async () => {
    phone(false)
    render(<DateRangePicker />)
    fireEvent.click(screen.getByRole("button", { name: "Pick a date range" }))

    const popover = await screen.findByRole("dialog")
    expect(within(popover).queryByRole("button", { name: "Close" })).not.toBeInTheDocument()
    expect(within(popover).getAllByRole("grid")).toHaveLength(2)
    // A fixed presets column: at its max-content it was all eight buttons in one line wide.
    expect(within(popover).getByRole("button", { name: "Today" }).parentElement).toHaveClass("sm:w-36", "sm:shrink-0", "sm:flex-col")
  })
})
