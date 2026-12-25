"use client"

import { useQuery } from "@tanstack/react-query"

import { useAuth } from "@/hooks/use-auth"
import { ficStatusSchema, type FicStatus } from "@/types/fic"

/** The status route's own refusal to answer: its HTTP status and, on a 429, `Retry-After` in seconds. */
export class FicAskError extends Error {
  constructor(
    readonly status: number,
    readonly retryAfter: number | null,
  ) {
    super(`fic status ${status}`)
  }
}

/** The Fatture in Cloud connection, asked of the server. A failed ask is an error, never a state. */
export function useFicStatus() {
  const { getIdToken } = useAuth()
  return useQuery({
    queryKey: ["fic-status"],
    queryFn: async (): Promise<FicStatus> => {
      const idToken = await getIdToken()
      const res = await fetch("/api/fic/status", { headers: { authorization: `Bearer ${idToken}` } })
      if (!res.ok) throw new FicAskError(res.status, Number(res.headers.get("retry-after")) || null)
      return ficStatusSchema.parse(await res.json())
    },
    // One try, none on focus, and good for a few minutes of opening sheets: every ask is several
    // calls against Fatture in Cloud's quota. Settings' Check Connection asks again.
    staleTime: 5 * 60 * 1000,
    retry: false,
    refetchOnWindowFocus: false,
  })
}
