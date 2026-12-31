"use client"


import { getAppLanguage } from "@alter-ego/kernel/locale"
import { Toaster } from "@alter-ego/ui/ui/toaster"
import { TooltipProvider } from "@alter-ego/ui/ui/tooltip"
import { toast } from "@alter-ego/ui/use-toast"
import { focusManager, MutationCache, QueryClient, QueryClientProvider, useIsFetching } from "@tanstack/react-query"
import { createTranslator, useTranslations } from "next-intl"
import { useState, useEffect } from "react"

import { LocaleProvider } from "@/components/locale-provider"
import { getBackend } from "@/lib/backend"
import { env } from "@/lib/env"
import { catalogs } from "@/messages"
import { useSettingsStore } from "@/stores/settings-store"

// Hands finance its backend and auth hook before any of its components render.
import "@/lib/finance-host"

// TanStack refetches stale queries on visibilitychange only, so clicking back into
// a window that never went hidden (a second monitor, side by side with Claude
// writing through MCP) kept the old data. Window focus now counts too; a tab
// switch fires both events, and the second joins the fetch already in flight.
// ponytail: no refetchInterval or onSnapshot, add them only if focus proves too little
if (typeof window !== "undefined") {
  focusManager.setEventListener((onFocus) => {
    const listener = () => onFocus()
    window.addEventListener("visibilitychange", listener)
    window.addEventListener("focus", listener)
    return () => {
      window.removeEventListener("visibilitychange", listener)
      window.removeEventListener("focus", listener)
    }
  })
}

/**
 * A thin bar across the top while any query fetches: a background refresh keeps
 * the page on screen, so this is the only sign data may change. It mounts after
 * 300 ms, so fast fetches never flash it, and is fixed, so nothing shifts.
 */
function FetchingBar() {
  const t = useTranslations()
  const fetching = useIsFetching() > 0
  const [shown, setShown] = useState(false)

  useEffect(() => {
    if (!fetching) return
    const timer = setTimeout(() => setShown(true), 300)
    return () => {
      clearTimeout(timer)
      setShown(false)
    }
  }, [fetching])

  if (!shown) return null
  return (
    <div
      role="progressbar"
      aria-label={t("frame.refreshing")}
      className="bg-primary pointer-events-none fixed inset-x-0 top-0 z-[100] h-0.5 motion-safe:animate-pulse"
    />
  )
}

function ThemeApplier() {
  const theme = useSettingsStore((s) => s.theme)

  useEffect(() => {
    const root = document.documentElement
    if (theme === "dark") {
      root.classList.add("dark")
    } else if (theme === "light") {
      root.classList.remove("dark")
    } else {
      // system
      const mq = window.matchMedia("(prefers-color-scheme: dark)")
      root.classList.toggle("dark", mq.matches)
      const handler = (e: MediaQueryListEvent) => root.classList.toggle("dark", e.matches)
      mq.addEventListener("change", handler)
      return () => mq.removeEventListener("change", handler)
    }
  }, [theme])

  return null
}

/**
 * Whether the page puts the backend on window: the mock, or Firebase on the local
 * emulator. Never a production Firebase build: NEXT_PUBLIC_USE_EMULATOR is inlined
 * at build time, no apphosting*.yaml sets it, and with it set the SDK talks to
 * localhost only (configureForEmulator), so there is no real data to reach.
 */
export function exposesBackend(e: Pick<typeof env, "NEXT_PUBLIC_BACKEND" | "NEXT_PUBLIC_USE_EMULATOR">): boolean {
  return e.NEXT_PUBLIC_BACKEND === "mock" || e.NEXT_PUBLIC_USE_EMULATOR
}

/** The first word of each Personal Finance query key; providers.test.tsx checks it against the package. */
export const FINANCE_QUERY_KEYS: ReadonlySet<unknown> = new Set([
  "accounts", "budgets", "categories", "categorization-rules", "dashboard", "descriptions", "dismissedSubscriptions",
  "net-worth-at", "net-worth-history", "recurring", "recurring-history", "reports", "reports-comparison", "savings-goals",
  "tags", "transactions",
])

export function Providers({ children }: { children: React.ReactNode }) {
  const [queryClient] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: {
            // The minute is for moving between pages. Coming back to the window reads a company or rent
            // list again whatever its age: chat may have written meanwhile. Personal Finance reads again
            // only when stale: its dialogs reset on new data, and some of its reads are a whole collection.
            // A query that must not read at all (Fatture in Cloud) opts out.
            staleTime: 60 * 1000,
            refetchOnWindowFocus: (query) => FINANCE_QUERY_KEYS.has(query.queryKey[0]) || "always",
          },
        },
        // Every mutation hook in the app defined onSuccess and nothing else, so a
        // rejected write — a Firestore rule refusing a value, a dropped connection —
        // left the UI unchanged and silent. One cache-level handler covers all of
        // them, including the hand-written hooks that never used the CRUD factories.
        // meta.silent opts out a write nobody clicked (the dashboard's daily
        // snapshot): it retries on the next visit, so a toast would only alarm.
        mutationCache: new MutationCache({
          onError: (error, _variables, _onMutateResult, mutation) => {
            if (mutation.meta?.silent) return
            // Outside React, so no hook: the translator for the language the app speaks now.
            const language = getAppLanguage()
            const t = createTranslator({ locale: language, messages: catalogs[language] })
            toast({
              variant: "destructive",
              title: t("frame.changeNotSaved"),
              description: error instanceof Error ? error.message : t("settings.unknownError"),
            })
          },
        }),
      })
  )

  // e2e and scripts only: a spec empties the cache so each page it visits loads
  // from nothing, as after a reload (which would wipe the mock's in-memory data).
  // __mockBackend lets a spec, `pnpm shots` or `pnpm seed:demo` seed data faster
  // than through the UI; on the emulator it is the Firebase adapter, named as before.
  useEffect(() => {
    if (!exposesBackend(env)) return
    const w = window as { __clearQueryCache?: () => void; __mockBackend?: unknown }
    w.__clearQueryCache = () => queryClient.clear()
    w.__mockBackend = getBackend()
  }, [queryClient])

  return (
    <QueryClientProvider client={queryClient}>
      <TooltipProvider>
        <ThemeApplier />
        {/* Inside the language: the loader's name and the toasts' close buttons are words too. */}
        <LocaleProvider>
          <FetchingBar />
          {children}
          <Toaster />
        </LocaleProvider>
      </TooltipProvider>
    </QueryClientProvider>
  )
}
