/**
 * An update hook stays pending until the list it invalidates is back: a dialog left
 * open on the item (Amend Contract after a Remove) must not write again from the
 * copy the write replaced.
 */
import { QueryClient, QueryClientProvider, useQuery } from "@tanstack/react-query"
import { act, renderHook, waitFor } from "@testing-library/react"
import { describe, expect, it, vi } from "vitest"

import { createUpdateHook } from "../create-crud-hooks"

import type { ReactNode } from "react"

describe("createUpdateHook", () => {
  it("stays pending until the list it invalidates is refetched", async () => {
    let release = () => {}
    const list = vi
      .fn<() => Promise<string[]>>()
      .mockResolvedValueOnce(["before"])
      .mockImplementationOnce(() => new Promise((resolve) => (release = () => resolve(["after"]))))
    const useUpdate = createUpdateHook<string>(["things"], async () => {})
    const client = new QueryClient()
    const wrapper = ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    )
    const { result } = renderHook(
      () => ({ list: useQuery({ queryKey: ["things", "u1"], queryFn: list }), update: useUpdate("u1") }),
      { wrapper },
    )
    await waitFor(() => expect(result.current.list.data).toEqual(["before"]))

    act(() => result.current.update.mutate({ id: "x", input: "y" }))
    await waitFor(() => expect(list).toHaveBeenCalledTimes(2))
    // Written, but the list still holds the copy from before: not done yet.
    expect(result.current.update.isPending).toBe(true)
    expect(result.current.list.data).toEqual(["before"])

    act(() => release())
    await waitFor(() => expect(result.current.update.isPending).toBe(false))
    expect(result.current.list.data).toEqual(["after"])
  })
})

describe("createUpdateHook with an input worked out from the stored record", () => {
  type Item = { id: string; tags: string[] }
  function setup(read: () => Promise<Item[]>) {
    const write = vi.fn(async () => {})
    const reader = vi.fn(read)
    const useUpdate = createUpdateHook<{ tags: string[] }, Item>(["items"], write, undefined, reader)
    const client = new QueryClient()
    const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>
    const { result } = renderHook(() => useUpdate("u1"), { wrapper })
    const run = async (input: Parameters<typeof result.current.mutateAsync>[0]["input"]) => {
      let out: unknown
      await act(async () => {
        out = await result.current.mutateAsync({ id: "x", input }).catch((e: Error) => e.message)
      })
      return out
    }
    return { write, reader, client, run }
  }
  const stored = async () => [{ id: "x", tags: ["chat"] }]

  it("reads nothing for a plain input", async () => {
    const { reader, write, run } = setup(stored)
    await run({ tags: ["page"] })
    expect(reader).not.toHaveBeenCalled()
    expect(write).toHaveBeenCalledWith("u1", "x", { tags: ["page"] })
  })

  it("hands the stored record over, writes what comes back and keeps the list read", async () => {
    const { write, client, run } = setup(stored)
    expect(await run((item) => ({ tags: [...item.tags, "page"] }))).toBe(true)
    expect(write).toHaveBeenCalledWith("u1", "x", { tags: ["chat", "page"] })
    expect(client.getQueryData(["items", "u1"])).toEqual([{ id: "x", tags: ["chat"] }])
  })

  it("awaits a function that reads more before it answers", async () => {
    const { write, run } = setup(stored)
    expect(await run(async (item) => ({ tags: [...item.tags, "later"] }))).toBe(true)
    expect(write).toHaveBeenCalledWith("u1", "x", { tags: ["chat", "later"] })
  })

  it("writes nothing when that function rejects or answers null later", async () => {
    const { write, run } = setup(stored)
    expect(await run(async () => Promise.reject(new Error("unread")))).toBe("unread")
    expect(await run(async () => null)).toBe(false)
    expect(write).not.toHaveBeenCalled()
  })

  it("writes nothing when the function answers null", async () => {
    const { write, run } = setup(stored)
    expect(await run(() => null)).toBe(false)
    expect(write).not.toHaveBeenCalled()
  })

  const UNREAD = "The saved record couldn’t be read again, so nothing was saved. Reload the page."
  it.each([
    ["the read fails", () => Promise.reject(new Error("offline")), UNREAD, undefined],
    ["the read is empty, as a refused one is", async () => [], UNREAD, undefined],
    // The list is shown, so the deleted record leaves the page.
    ["the record is gone", async () => [{ id: "other", tags: [] }], "It was deleted in the meantime, so nothing was saved.", [{ id: "other", tags: [] }]],
  ])("writes nothing and says why when %s", async (_, read, message, shown) => {
    const { write, client, run } = setup(read)
    expect(await run(() => ({ tags: [] }))).toBe(message)
    expect(client.getQueryData(["items", "u1"])).toEqual(shown)
    expect(write).not.toHaveBeenCalled()
  })
})
