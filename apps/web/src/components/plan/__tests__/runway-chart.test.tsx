/** The Projections balance chart's month labels stay inside the drawing, which hides what runs past it. */
import { render } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { LocaleProvider } from "@/components/locale-provider"
import { useSettingsStore } from "@/stores/settings-store"

import { RunwayChart } from "../runway-chart"

beforeEach(() => {
  vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} })
})
afterEach(() => {
  vi.unstubAllGlobals()
  useSettingsStore.setState({ language: "en" })
})

// happy-dom measures no text: the labels' 11px font runs about 6px a character.
const CHAR_W = 6

describe("the last month's label", () => {
  it.each([
    ["en", 6, "May 27"],
    ["it", 6, "mag 27"],
    ["en", 12, "Nov 27"],
    ["it", 12, "nov 27"],
  ] as const)("ends inside the drawing (%s, %i months)", (language, count, last) => {
    useSettingsStore.setState({ language })
    const months = Array.from({ length: count }, (_, i) => new Date(Date.UTC(2026, 11 + i, 1)).toISOString().slice(0, 7))
    const { container } = render(
      <LocaleProvider>
        <RunwayChart points={[null, ...months].map((yearMonth) => ({ yearMonth, balance: 1000 }))} floor={null} />
      </LocaleProvider>,
    )
    const label = [...container.querySelectorAll('text[text-anchor="middle"]')].at(-1)!
    expect(label.textContent).toBe(last)
    const drawing = Number(container.querySelector("svg")!.getAttribute("viewBox")!.split(" ")[2])
    expect(Number(label.getAttribute("x")) + (last.length * CHAR_W) / 2).toBeLessThanOrEqual(drawing)
  })
})

it("takes its height from the first draw, before its width is measured", () => {
  const { container } = render(
    <LocaleProvider>
      <RunwayChart points={[{ yearMonth: null, balance: 1000 }, { yearMonth: "2026-11", balance: 900 }]} floor={null} />
    </LocaleProvider>,
  )
  const svg = container.querySelector("svg")!
  expect(svg.style.height).toBe(`${svg.getAttribute("viewBox")!.split(" ")[3]}px`)
})
