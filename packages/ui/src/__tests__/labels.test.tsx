import { setAppLanguage } from "@alter-ego/kernel/locale"
import { act, fireEvent, render, screen, within } from "@testing-library/react"
import { afterEach, describe, expect, it } from "vitest"

import { FiltersSheet } from "../filters-sheet"
import { defaultLabels, fill, KitLabelsProvider, type KitLabels } from "../labels"
import { InlineEditor } from "../page/inline-editor"
import { MonthStepper } from "../page/month-stepper"
import { OnThisPage } from "../page/on-this-page"
import { PageHeader } from "../page/page-header"
import { PageError, PageLoader } from "../page/page-state"
import { SignedAmount } from "../page/signed-amount"
import { StatStrip } from "../page/stat-card"
import { TagList } from "../page/status-pill"
import { Timeline } from "../page/timeline"
import { DateRangePicker } from "../ui/date-range-picker"
import { Dialog, DialogContent, DialogTitle } from "../ui/dialog"
import { Toast, ToastProvider, ToastViewport, ToastClose } from "../ui/toast"
import { Toaster } from "../ui/toaster"
import { toast } from "../use-toast"

// Every word of the kit marked, so a component that kept a literal shows it.
const marked = Object.fromEntries(Object.entries(defaultLabels).map(([k, v]) => [k, `«${v}»`])) as KitLabels
const wrap = (node: React.ReactNode) => <KitLabelsProvider labels={marked}>{node}</KitLabelsProvider>

afterEach(() => setAppLanguage("en"))

describe("the kit's own words come from the labels context", () => {
  it("reads English with no provider", () => {
    render(<PageLoader />)
    expect(screen.getByRole("status", { name: "Loading" })).toBeInTheDocument()
  })

  it("names the dialog's close button and the loader", () => {
    render(
      wrap(
        <Dialog open>
          <DialogContent>
            <DialogTitle>t</DialogTitle>
          </DialogContent>
        </Dialog>,
      ),
    )
    expect(within(screen.getByRole("dialog")).getByRole("button", { name: "«Close»" })).toBeInTheDocument()
  })

  it("names the loader", () => {
    render(wrap(<PageLoader />))
    expect(screen.getByRole("status", { name: "«Loading»" })).toBeInTheDocument()
  })

  it("words the page error card", () => {
    render(wrap(<PageError onRetry={() => {}} />))
    expect(screen.getByText("«Failed to load data»")).toBeInTheDocument()
    expect(screen.getByRole("button", { name: "«Try Again»" })).toBeInTheDocument()
  })

  it("words the filters sheet, with the count filled in", () => {
    render(wrap(<FiltersSheet active={2}>x</FiltersSheet>))
    fireEvent.click(screen.getByRole("button", { name: "«Filters (2)»" }))
    const sheet = screen.getByRole("dialog", { name: "«Filters»" })
    expect(within(sheet).getByRole("button", { name: "«Done»" })).toBeInTheDocument()
    expect(within(sheet).getByRole("button", { name: "«Close»" })).toBeInTheDocument()
    expect(within(sheet).getByText("«Narrow the list. Changes apply at once.»")).toBeInTheDocument()
  })

  it("words the page header's back link, a tag list's overflow and a transfer's direction", () => {
    render(
      wrap(
        <>
          <PageHeader title="T" back={{ href: "/x", label: "Clients" }} />
          <TagList items={["a", "b", "c"]} max={1} />
          <SignedAmount amount={5} kind="transfer" counterpart="Cash" format={String} />
        </>,
      ),
    )
    expect(screen.getByRole("link", { name: /^«Back to »\s?Clients$/ })).toBeInTheDocument()
    expect(screen.getByText("« more»")).toBeInTheDocument()
    expect(screen.getByText(/«moved from»/)).toBeInTheDocument()
  })

  it("words the summary strip, the month stepper and the section index", () => {
    render(
      wrap(
        <>
          <StatStrip>x</StatStrip>
          <MonthStepper label="May" />
          <OnThisPage aria-label="Sections" items={[{ id: "a", label: "Alpha", state: "empty" }]} />
        </>,
      ),
    )
    expect(screen.getByRole("region", { name: "«Summary»" })).toBeInTheDocument()
    expect(screen.getByRole("group", { name: "«Month»" })).toBeInTheDocument()
    expect(screen.getByRole("button", { name: "«Previous month»" })).toBeInTheDocument()
    expect(screen.getByRole("button", { name: "«Next month»" })).toBeInTheDocument()
    expect(screen.getByText("«On this page»")).toBeInTheDocument()
    expect(screen.getByRole("link", { name: "«Alpha (empty)»" })).toBeInTheDocument()
  })

  it("words the date range picker's trigger and presets", () => {
    render(wrap(<DateRangePicker />))
    fireEvent.click(screen.getByRole("button", { name: "«Pick a date range»" }))
    for (const k of ["today", "yesterday", "last7Days", "last30Days", "thisMonth", "lastMonth", "last3Months", "thisYear"] as const) {
      expect(screen.getByRole("button", { name: marked[k] })).toBeInTheDocument()
    }
  })

  it("gives a toast's close button a name", () => {
    render(
      wrap(
        <ToastProvider>
          <Toast open>
            <ToastClose />
          </Toast>
          <ToastViewport />
        </ToastProvider>,
      ),
    )
    expect(screen.getByRole("button", { name: "«Close»" })).toBeInTheDocument()
  })

  it("names the toasts' region, with the hotkey Radix fills in", () => {
    render(wrap(<Toaster />))
    expect(screen.getByRole("region", { name: "«Notifications (F8)»" })).toBeInTheDocument()
  })

  it("words the screen-reader announcement of a toast", async () => {
    render(wrap(<Toaster />))
    act(() => {
      toast({ title: "Saved" })
    })
    expect(await screen.findByText(/^«Notification»\s+Saved$/)).toBeInTheDocument()
  })

  it("words the inline editor's Cancel, its saving state and its counter", () => {
    const editor = (saving: boolean) => (
      <InlineEditor labelledBy="h" question="q" value="abc" onChange={() => {}} maxLength={4000} saveLabel="Save" onSave={() => {}} onCancel={() => {}} saving={saving} />
    )
    const { rerender } = render(wrap(editor(false)))
    expect(screen.getByRole("button", { name: "«Cancel»" })).toBeInTheDocument()
    rerender(wrap(editor(true)))
    expect(screen.getByText("«Saving…»")).toBeInTheDocument()
    setAppLanguage("it")
    rerender(wrap(editor(true)))
    expect(screen.getByText("3 / 4.000")).toBeInTheDocument()
  })

  it("words the timeline's older entries, singular and plural", () => {
    const items = (n: number) => Array.from({ length: n }, (_, i) => ({ key: String(i), date: "d", content: "c" }))
    const { rerender } = render(wrap(<Timeline items={items(3)} phoneLimit={2} />))
    expect(screen.getByRole("button", { name: "«Show 1 older entry»" })).toBeInTheDocument()
    rerender(wrap(<Timeline items={items(4)} phoneLimit={2} />))
    expect(screen.getByRole("button", { name: "«Show 2 older entries»" })).toBeInTheDocument()
  })

  it("fills a template", () => {
    expect(fill("Filters ({count})", { count: 3 })).toBe("Filters (3)")
    expect(fill("{label} (empty)", { label: "A" })).toBe("A (empty)")
    expect(fill("{x}", {})).toBe("{x}")
  })
})
