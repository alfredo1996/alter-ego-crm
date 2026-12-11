import { describe, expect, it } from "vitest"

import { SOURCES } from "../calendar-month"

describe("the calendar's sources", () => {
  // On a phone the dot is the only per-item cue, and the legend's dots must tell the sources apart.
  it("gives each source its own dot colour", () => {
    const dots = Object.values(SOURCES).map((s) => s.dot)
    expect(new Set(dots).size).toBe(dots.length)
  })
})
