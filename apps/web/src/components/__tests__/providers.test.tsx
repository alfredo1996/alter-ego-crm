/**
 * The app's mutation hooks all define onSuccess and nothing else, so before this
 * every rejected write was silent: no toast, no console, and a UI that simply did
 * not change. The single MutationCache handler in Providers is what makes a
 * Firestore rule rejection or a dropped connection visible, so it gets a test.
 */

import { readdirSync, readFileSync } from "node:fs"
import { join } from "node:path"

import { QuickAddFab } from "@alter-ego/finance/components/quick-add-fab"
import { useMutation, useQuery } from "@tanstack/react-query"
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { afterEach, describe, it, expect, vi } from "vitest"

import { useSettingsStore } from "@/stores/settings-store"

import { exposesBackend, FINANCE_QUERY_KEYS, Providers } from "../providers"

vi.mock("next/navigation", () => ({ usePathname: () => "/costs", useRouter: () => ({}), useSearchParams: () => new URLSearchParams() }))
vi.mock("@/hooks/use-auth", () => ({ useAuth: () => ({ user: { id: "u1", displayName: null }, loading: false }) }))
const reads: Record<string, number> = {}
vi.mock("@/lib/backend", () => ({
  getBackend: () => ({
    ai: {},
    db: new Proxy({}, {
      get: (_db, method) => async () => {
        const name = String(method)
        reads[name] = (reads[name] ?? 0) + 1
        if (name !== "getAccounts") return []
        const at = new Date()
        return [{ id: "a1", userId: "u1", name: "Checking", type: "checking", currency: "EUR", balance: 1, openingBalance: 0, icon: null, color: null, isArchived: false, createdAt: at, updatedAt: at }]
      },
    }),
  }),
}))

// A failing assertion must not leave the next test in Italian.
afterEach(() => useSettingsStore.setState({ language: "en" }))

function FailingMutation() {
  const mutation = useMutation({
    mutationFn: async () => {
      throw new Error("Missing or insufficient permissions.")
    },
  })
  return (
    <button type="button" onClick={() => mutation.mutate()}>
      salva
    </button>
  )
}

// Note for whoever adds a sibling case: use-toast keeps its state in a module-level
// store, so toasts survive across tests in this file. Assert on presence, not absence.
describe("Providers mutation error handling", () => {
  it("surfaces a rejected mutation as a toast carrying the reason", async () => {
    render(
      <Providers>
        <FailingMutation />
      </Providers>,
    )

    screen.getByText("salva").click()

    await waitFor(() => expect(screen.getByText("Change not saved")).toBeInTheDocument())
    // The Firestore message is what tells you WHICH rule refused the write.
    expect(screen.getByText("Missing or insufficient permissions.")).toBeInTheDocument()
  })

  it("words the toast in the app's language", async () => {
    useSettingsStore.setState({ language: "it" })
    render(
      <Providers>
        <FailingMutation />
      </Providers>,
    )
    screen.getByText("salva").click()
    await waitFor(() => expect(screen.getByText("Modifica non salvata")).toBeInTheDocument())
    expect(screen.getByText("Missing or insufficient permissions.")).toBeInTheDocument()
  })

  // A background write nobody clicked (an automatic one) must still fail, but not with a toast.
  it("keeps a meta.silent mutation's failure out of the toasts", async () => {
    function BackgroundWrite() {
      const write = useMutation({
        meta: { silent: true },
        mutationFn: async () => {
          throw new Error("offline snapshot")
        },
      })
      return (
        <button type="button" onClick={() => write.mutate()}>
          {write.status}
        </button>
      )
    }
    render(
      <Providers>
        <BackgroundWrite />
      </Providers>,
    )

    screen.getByText("idle").click()

    // The cache-level onError runs before the mutation settles, so by "error" a toast would be up.
    await waitFor(() => expect(screen.getByText("error")).toBeInTheDocument())
    expect(screen.queryByText("offline snapshot")).not.toBeInTheDocument()
  })
})

// A tab left open used to keep its data until a visibilitychange: clicking back
// into a window that never went hidden refetched nothing. And a background
// refresh changed the page with no sign it was coming.
describe("Providers background refresh", () => {
  afterEach(() => {
    vi.useRealTimers()
    vi.restoreAllMocks()
  })

  it("reads again when the window regains focus, however fresh the data", async () => {
    const queryFn = vi.fn().mockResolvedValue("dati")
    function Reader() {
      return <span>{useQuery({ queryKey: ["focus"], queryFn }).data ?? "attesa"}</span>
    }
    render(
      <Providers>
        <Reader />
      </Providers>,
    )
    await waitFor(() => expect(screen.getByText("dati")).toBeInTheDocument())

    const focus = () =>
      act(async () => {
        window.dispatchEvent(new Event("focus"))
        await new Promise((r) => setTimeout(r, 10))
      })

    // Fresh or not: chat may have written since. This costs the page's reads again on each focus.
    await focus()
    expect(queryFn).toHaveBeenCalledTimes(2)
  })

  it("leaves a Personal Finance read a second old alone on focus, and reads a company one again", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    const company = vi.fn().mockResolvedValue("c")
    const finance = vi.fn().mockResolvedValue("f")
    function Reader() {
      const a = useQuery({ queryKey: ["companyExpenses", "u1"], queryFn: company }).data
      const b = useQuery({ queryKey: ["transactions", "u1"], queryFn: finance }).data
      return <span>{a && b ? "letti" : "attesa"}</span>
    }
    render(
      <Providers>
        <Reader />
      </Providers>,
    )
    await waitFor(() => expect(screen.getByText("letti")).toBeInTheDocument())
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1000)
      window.dispatchEvent(new Event("focus"))
      await vi.advanceTimersByTimeAsync(10)
    })
    expect([company.mock.calls.length, finance.mock.calls.length]).toEqual([2, 1])
  })

  it("keeps what is typed into New Transaction when the window regains focus", async () => {
    render(
      <Providers>
        <QuickAddFab />
      </Providers>,
    )
    await waitFor(() => expect(reads.getUniqueDescriptions).toBe(1))
    fireEvent.click(screen.getByRole("button", { name: "New Transaction" }))
    await screen.findByRole("dialog")
    const description = () => screen.getByLabelText<HTMLInputElement>("Description")
    await act(() => new Promise((r) => setTimeout(r, 50)))
    fireEvent.change(description(), { target: { value: "Groceries" } })
    await act(async () => {
      window.dispatchEvent(new Event("focus"))
      await new Promise((r) => setTimeout(r, 50))
    })
    expect(description().value).toBe("Groceries")
    expect(reads.getUniqueDescriptions).toBe(1)
  })

  // A new Personal Finance query not in the list would be read on every focus; a company one in it would go stale.
  it("lists every Personal Finance query key, and no company or rent one", () => {
    const keysUnder = (dir: string) => {
      const found = new Set<string>()
      for (const file of readdirSync(dir, { recursive: true, encoding: "utf8" })) {
        if (!/\.tsx?$/.test(file) || file.includes("__tests__")) continue
        const source = readFileSync(join(dir, file), "utf8")
        for (const [, key] of source.matchAll(/(?:queryKey: |_KEY = |createListHook(?:<[^>]*>)?\(\s*)\["([^"]+)"/g)) found.add(key)
      }
      return [...found].sort()
    }
    const root = join(__dirname, "../..")
    expect(keysUnder(join(root, "../../../packages/modules/finance/src"))).toEqual([...FINANCE_QUERY_KEYS].sort())
    const others = [
      ...["hooks", "components", "lib"].flatMap((dir) => keysUnder(join(root, dir))),
      ...keysUnder(join(root, "../../../packages/modules/rent/src")),
    ]
    expect(others.filter((k) => FINANCE_QUERY_KEYS.has(k))).toEqual([])
  })

  it("still reads nothing again on a remount inside staleTime, and leaves an opted-out query alone on focus", async () => {
    const queryFn = vi.fn().mockResolvedValue("dati")
    const optedOut = vi.fn().mockResolvedValue("una volta")
    function Reader() {
      const a = useQuery({ queryKey: ["minute"], queryFn }).data
      const b = useQuery({ queryKey: ["once"], queryFn: optedOut, refetchOnWindowFocus: false }).data
      return <span>{a && b ? "letti" : "attesa"}</span>
    }
    const view = (page: number) => (
      <Providers>
        <Reader key={page} />
      </Providers>
    )
    const { rerender } = render(view(1))
    await waitFor(() => expect(screen.getByText("letti")).toBeInTheDocument())
    rerender(view(2))
    expect(queryFn).toHaveBeenCalledTimes(1)
    await act(async () => {
      window.dispatchEvent(new Event("focus"))
      await new Promise((r) => setTimeout(r, 10))
    })
    expect(optedOut).toHaveBeenCalledTimes(1)
  })

  function Fetching({ ms }: { ms: number }) {
    const { data } = useQuery({
      queryKey: ["slow", ms],
      queryFn: () => new Promise<string>((r) => setTimeout(() => r("pronto"), ms)),
    })
    return <span>{data ?? "attesa"}</span>
  }
  const advance = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms))

  it("shows the top bar only while a query fetches, and only after 300 ms", async () => {
    vi.useFakeTimers()
    render(
      <Providers>
        <Fetching ms={1000} />
      </Providers>,
    )

    await advance(250)
    expect(screen.queryByRole("progressbar")).not.toBeInTheDocument()
    await advance(100)
    expect(screen.getByRole("progressbar", { name: "Refreshing data" })).toBeInTheDocument()

    await advance(1000)
    expect(screen.getByText("pronto")).toBeInTheDocument()
    expect(screen.queryByRole("progressbar")).not.toBeInTheDocument()
  })

  it("never shows the bar for a fetch faster than the delay", async () => {
    vi.useFakeTimers()
    render(
      <Providers>
        <Fetching ms={100} />
      </Providers>,
    )

    await advance(50)
    expect(screen.queryByRole("progressbar")).not.toBeInTheDocument()
    await advance(100)
    expect(screen.getByText("pronto")).toBeInTheDocument()
    // The pending 300 ms timer must die with the fetch, not pop the bar up late.
    await advance(1000)
    expect(screen.queryByRole("progressbar")).not.toBeInTheDocument()
  })
})

// window.__mockBackend is how e2e specs and `pnpm seed:demo` write data. The
// emulator gets it too; a production Firebase build must not.
describe("exposesBackend", () => {
  it("exposes the mock and Firebase on the emulator, not Firebase without it", () => {
    expect(exposesBackend({ NEXT_PUBLIC_BACKEND: "mock", NEXT_PUBLIC_USE_EMULATOR: false })).toBe(true)
    expect(exposesBackend({ NEXT_PUBLIC_BACKEND: "firebase", NEXT_PUBLIC_USE_EMULATOR: true })).toBe(true)
    expect(exposesBackend({ NEXT_PUBLIC_BACKEND: "firebase", NEXT_PUBLIC_USE_EMULATOR: false })).toBe(false)
  })
})
