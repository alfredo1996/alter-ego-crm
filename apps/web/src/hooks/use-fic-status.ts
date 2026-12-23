"use client"

import { useQuery } from "@tanstack/react-query"

import { useAuth } from "@/hooks/use-auth"

import type { FicStatus } from "@/types/fic"

/** The Fatture in Cloud connection, asked of the server. A failed ask is an error, never a state. */
export function useFicStatus() {
  const { getIdToken } = useAuth()
  return useQuery({
    queryKey: ["fic-status"],
    queryFn: async (): Promise<FicStatus> => {
      const idToken = await getIdToken()
      const res = await fetch("/api/fic/status", { headers: { authorization: `Bearer ${idToken}` } })
      if (!res.ok) throw new Error(`fic status ${res.status}`)
      return (await res.json()) as FicStatus
    },
    // One try, and none on focus: every ask is a call against Fatture in Cloud's quota.
    retry: false,
    refetchOnWindowFocus: false,
  })
}
