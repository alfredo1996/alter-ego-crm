import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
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
  it.each([
    ["by this tab", [{ id: "t" }]],
    ["by another tab or device first", []],
  ])("%s: leaves the cached rules, transactions, accounts, Dashboard and Reports stale", async (_, posted) => {
    generateDue.mockResolvedValue(posted)
    localStorage.clear()
    const client = new QueryClient()
    const keys = ["recurring", "transactions", "accounts", "dashboard", "reports"]
    for (const key of keys) client.setQueryData([key, "u1"], {})
    renderHook(() => useGenerateDue("u1"), {
      wrapper: ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>,
    })
    await waitFor(() => expect(keys.filter((key) => !client.getQueryState([key, "u1"])?.isInvalidated)).toEqual([]))
  })
})
