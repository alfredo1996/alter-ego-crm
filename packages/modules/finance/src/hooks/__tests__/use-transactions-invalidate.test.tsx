import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { act, renderHook } from "@testing-library/react"
import { describe, expect, it, vi } from "vitest"

import { useCreateTransaction, useDeleteTransaction, useUpdateTransaction } from "../use-transactions"

import type { ReactNode } from "react"

vi.mock("../../host", async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  getBackend: () => ({ db: { createTransaction: vi.fn(), updateTransaction: vi.fn(), deleteTransaction: vi.fn() } }),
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
