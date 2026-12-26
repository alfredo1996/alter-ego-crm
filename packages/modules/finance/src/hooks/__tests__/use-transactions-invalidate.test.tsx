import { MutationCache, QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { act, renderHook, waitFor } from "@testing-library/react"
import { describe, expect, it, vi } from "vitest"

import { useGenerateDue } from "../use-recurring"
import { useCreateTransaction, useDeleteTransaction, useUpdateTransaction } from "../use-transactions"

import type { ReactNode } from "react"

const generateDue = vi.hoisted(() => vi.fn())

vi.mock("../../host", async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  getBackend: () => ({ db: { createTransaction: vi.fn(), updateTransaction: vi.fn(), deleteTransaction: vi.fn(), generateDue } }),
}))

describe("one transaction written", () => {
  it.each([
    ["created", useCreateTransaction, {}],
    ["updated", useUpdateTransaction, { id: "t", input: {} }],
    ["deleted", useDeleteTransaction, "t"],
  ])("%s: the cached Reports are stale", async (_, useWrite, variables) => {
    const client = new QueryClient()
    client.setQueryData(["reports", "u1", "month"], {})
    const { result } = renderHook(() => useWrite("u1"), {
      wrapper: ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>,
    })
    await act(() => (result.current.mutateAsync as (v: unknown) => Promise<unknown>)(variables))
    expect(client.getQueryState(["reports", "u1", "month"])?.isInvalidated).toBe(true)
  })
})

describe("due bills posted", () => {
  const keys = ["recurring", "transactions", "accounts", "dashboard", "reports"]
  const overdue = [{ isActive: true, nextDueDate: new Date(2020, 0, 1) }]
  const open = (userId: string, rules: unknown[]) => {
    const onError = vi.fn()
    const client = new QueryClient({ mutationCache: new MutationCache({ onError }) })
    for (const key of keys) client.setQueryData([key, userId], key === "recurring" ? rules : {})
    const { unmount } = renderHook(() => useGenerateDue(userId), {
      wrapper: ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>,
    })
    return { unmount, onError, stale: () => keys.filter((key) => client.getQueryState([key, userId])?.isInvalidated) }
  }

  it.each([
    ["by this tab", overdue, () => generateDue.mockResolvedValue([{ id: "t" }]), keys],
    ["by another tab or device first", overdue, () => generateDue.mockResolvedValue([]), keys],
    ["in part, before the run failed", overdue, () => generateDue.mockRejectedValue(new Error("offline")), keys],
    ["not at all, with nothing due", [], () => generateDue.mockResolvedValue([]), ["recurring"]],
  ])("%s: leaves stale what may have changed", async (_, rules, run, expected) => {
    generateDue.mockReset()
    run()
    localStorage.clear()
    const page = open("u1", rules)
    await waitFor(() => expect(page.stale()).toEqual(expected))
  })

  it("is run for each person who signs in on the browser, even while another's run is out", async () => {
    generateDue.mockReset().mockReturnValueOnce(new Promise(() => {})).mockResolvedValue([])
    localStorage.clear()
    open("u1", []).unmount()
    open("u2", [])
    await waitFor(() => expect(generateDue.mock.calls.map((call) => call[0])).toEqual(["u1", "u2"]))
  })
})
