import { act, render } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { ProjectionChart } from "../projection-chart"

import type { ProjectionMonth } from "@/lib/projection"

// happy-dom never lays out: the observer is driven by hand, as a resize would.
let resize: (width: number) => void
beforeEach(() => {
  vi.stubGlobal(
    "ResizeObserver",
    class {
      constructor(private cb: ResizeObserverCallback) {}
      observe() {
        resize = (width) => this.cb([{ contentRect: { width } } as ResizeObserverEntry], this as unknown as ResizeObserver)
      }
      disconnect() {}
    },
  )
})
afterEach(() => vi.unstubAllGlobals())

const months: ProjectionMonth[] = Array.from({ length: 24 }, (_, i) => ({
  yearMonth: `${2026 + Math.floor((i + 9) / 12)}-${String(((i + 9) % 12) + 1).padStart(2, "0")}`,
  lines: [],
  revenue: 10_000 + i * 100,
  costs: 2_000,
  collaborators: 0,
  otherCosts: 2_000,
  rent: 0,
}))

describe("ProjectionChart", () => {
  // Unmeasured it draws at a default width; squeezed into a phone it must not be short, or Back's scroll lands off.
  it("takes its height from the first draw, before its width is measured", () => {
    const { container } = render(<ProjectionChart timeline={months} />)
    const svg = container.querySelector("svg")!
    expect(svg.style.height).toBe("226px")
    act(() => resize(325))
    expect(svg.style.height).toBe("226px")
  })

  it("draws at its container's width, so a phone gets real 11 px labels and no side scroll", () => {
    const { container } = render(<ProjectionChart timeline={months} />)
    act(() => resize(325))
    const svg = container.querySelector("svg")!
    expect(svg.getAttribute("viewBox")).toBe("0 0 325 226")
    expect(container.querySelector(".overflow-x-auto")).toBeNull()
    const labels = [...svg.querySelectorAll("text")]
    expect(labels.every((t) => t.getAttribute("class")!.includes("text-[11px]"))).toBe(true)
    // 265 px of plot holds nine 28 px month labels: every third of 24 months.
    const monthLabels = labels.filter((t) => /^\d\d$/.test(t.textContent!))
    expect(monthLabels).toHaveLength(8)
  })

  it("labels every month when the width allows", () => {
    const { container } = render(<ProjectionChart timeline={months.slice(0, 12)} />)
    act(() => resize(900))
    const monthLabels = [...container.querySelectorAll("text")].filter((t) => /^\d\d$/.test(t.textContent!))
    expect(monthLabels).toHaveLength(12)
  })

  const draw = (timeline: ProjectionMonth[], width = 700) => {
    const out = render(<ProjectionChart timeline={timeline} />)
    act(() => resize(width))
    return out.container
  }
  const attr = (el: Element | null, name: string) => Number(el!.getAttribute(name))

  it("draws a Billed bar and a narrower Net bar in front, on € ticks", () => {
    const container = draw(months.slice(0, 2))
    // 10,000 and 10,100 billed: ticks at 4k, 8k, 12k.
    const ticks = [...container.querySelectorAll("text:not(.font-medium)")].map((t) => t.textContent).filter((t) => t!.startsWith("€"))
    expect(ticks).toEqual(["€0", "€4k", "€8k", "€12k"])
    // 180 px for 12,000: 10,000 billed is 150 px, 8,000 net (less 2,000 costs) 120 px, and narrower.
    const billed = container.querySelector("rect.fill-border-strong")!
    const net = container.querySelector("rect.fill-primary")!
    expect(attr(billed, "height")).toBeCloseTo(150)
    expect(attr(net, "height")).toBeCloseTo(120)
    expect(attr(net, "width")).toBeLessThan(attr(billed, "width"))
    expect(container.querySelector("figcaption")!.textContent).toBe("BilledNet, after collaborators and other costs")
  })

  it("draws a losing month as a danger bar below the axis, on a scale that reaches it", () => {
    const container = draw([{ ...months[0], revenue: 1_000, costs: 1_550 }])
    const loss = container.querySelector("rect.fill-danger")!
    const base = attr(container.querySelector("line.stroke-border:not([stroke-dasharray])"), "y1")
    // Steps of 400: the scale runs -800 to 1,200 over 180 px, so -550 is 49.5 px, hanging from the axis.
    expect(attr(loss, "y")).toBeCloseTo(base)
    expect(attr(loss, "height")).toBeCloseTo(49.5)
    expect(container.querySelector("rect.fill-primary")).toBeNull()
    expect([...container.querySelectorAll("text")].map((t) => t.textContent)).toContain("-€800")
  })

  it("labels each bar's net up to 6 months, and none beyond", () => {
    const labelled = (n: number) => [...draw(months.slice(0, n), 400).querySelectorAll("text.font-medium")].map((t) => t.textContent).filter((t) => t!.startsWith("€"))
    expect(labelled(2)).toEqual(["€8k", "€8.1k"])
    expect(labelled(7)).toEqual([])
  })

  describe("with rent", () => {
    const rented = [{ ...months[0], revenue: 10_000, costs: 2_000, rent: 2_000 }]
    const heightOf = (container: HTMLElement, fill: string) => Number(container.querySelector(`rect.${fill}`)?.getAttribute("height"))

    it("stacks the rent due on Billed, and Net, rent included, in front", () => {
      const container = draw(rented)
      // 12,000 on the axis over 180 px: 10,000 billed is 150 px, 2,000 rent 30 px, 10,000 net (12,000 less 2,000 costs) 150 px.
      expect([heightOf(container, "fill-border-strong"), heightOf(container, "fill-rent"), heightOf(container, "fill-primary")]).toEqual([150, 30, 150])
      const billed = container.querySelector("rect.fill-border-strong")!
      const rent = container.querySelector("rect.fill-rent")!
      expect(Number(rent.getAttribute("y")) + 30).toBeCloseTo(Number(billed.getAttribute("y")))
      expect(container.querySelector("title")!.textContent).toBe("Oct 2026: €10,000 billed, €2,000 rent due, €2,000 costs, €10,000 net")
      expect(container.querySelector("figcaption")!.textContent).toBe("BilledRent dueNet, rent included, after collaborators and other costs")
    })

    it("draws the same Billed bar for a month at 3 and at 6 months, when only the 6-month horizon has rent", () => {
      const three = draw(months.slice(0, 3))
      // Rent far below the axis step, so both horizons share a scale and the grey bar must match.
      const six = draw([...months.slice(0, 3), ...months.slice(3, 6).map((m) => ({ ...m, rent: 500 }))])
      const first = (c: HTMLElement) => ["y", "height", "width"].map((a) => c.querySelector("rect.fill-border-strong")!.getAttribute(a))
      expect(first(six)).toEqual(first(three))
      expect(three.querySelector("rect.fill-rent")).toBeNull()
      expect(six.querySelector("rect.fill-rent")).not.toBeNull()
    })
  })
})
