// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { logged, readLog } from "../read-log"

const switchTo = (value: string | null) => vi.stubGlobal("localStorage", { getItem: (key: string) => (key === "read-log" ? value : null) })
const debug = vi.spyOn(console, "debug").mockImplementation(() => {})

beforeEach(() => {
  readLog.length = 0
  debug.mockClear()
})
afterEach(() => {
  vi.unstubAllGlobals()
})

describe("logged, switch off", () => {
  it.each([
    ["there is no localStorage", () => vi.stubGlobal("localStorage", undefined)],
    ["the key is not set", () => switchTo(null)],
    ["reading localStorage throws", () => vi.stubGlobal("localStorage", { getItem: () => { throw new Error("denied") } })],
  ])("hands back run's own promise and records nothing when %s", async (_name, arrange) => {
    arrange()
    const result = Promise.resolve([1, 2])
    const size = vi.fn(() => 2)
    const label = { get path(): string { throw new Error("label was read") } }
    expect(logged(label, () => result, size)).toBe(result)
    await result
    expect(size).not.toHaveBeenCalled()
    expect(debug).not.toHaveBeenCalled()
    expect(readLog).toEqual([])
  })
})

describe("logged, switch on", () => {
  beforeEach(() => switchTo("1"))

  it.each([
    ["a name", "transactions count", "transactions count"],
    ["a collection reference", { path: "users/u1/journal" }, "journal"],
    ["a document reference", { path: "users/u1/company_settings/main" }, "company_settings"],
    ["a query", { _query: { path: { canonicalString: () => "users/u1/invoices" } } }, "invoices"],
    ["something it cannot name", {}, "?"],
    ["a query whose internals an SDK upgrade changed", { _query: { path: { canonicalString: "users/u1/invoices" } } }, "?"],
  ])("records the read of %s", async (_name, target, label) => {
    await expect(logged(target, async () => [1, 2, 3], (r) => r.length)).resolves.toEqual([1, 2, 3])
    expect(readLog).toEqual([{ label, docs: 3, ms: expect.any(Number) }])
    expect(readLog[0].ms).toBeGreaterThanOrEqual(0)
    expect((globalThis as { readLog?: unknown }).readLog).toBe(readLog)
    expect(debug.mock.calls).toEqual([[`[read] ${label} 3 docs ${readLog[0].ms} ms`]])
  })

  it("times the read from before it starts to when it settles", async () => {
    const now = vi.spyOn(performance, "now").mockReturnValue(100)
    await logged("journal", async () => void now.mockReturnValue(195), () => 0)
    now.mockRestore()
    expect(readLog).toEqual([{ label: "journal", docs: 0, ms: 95 }])
  })

  it("records a read that rejects and rejects with the same error", async () => {
    const error = new Error("offline")
    await expect(logged("journal", () => Promise.reject(error), () => 9)).rejects.toBe(error)
    expect(readLog).toEqual([{ label: "journal", docs: 0, ms: expect.any(Number) }])
    expect(debug).toHaveBeenCalledTimes(1)
  })
})
