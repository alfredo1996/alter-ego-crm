"use client"

import { isoDate } from "@alter-ego/kernel/dates"
import { rentByMonth } from "@alter-ego/rent/rent"
import { useMemo } from "react"

import { useCompanyMovements } from "@/hooks/use-company-movements"
import { useLeases } from "@/hooks/use-leases"
import { isModuleOn } from "@/modules"

import type { RentMovement } from "@alter-ego/rent/rent"

const NONE: Record<string, number> = {}

/**
 * The rent the planning figures add, as plain numbers by month: what the leases ask for (`expected`) and what has been
 * received for each month (`received`, by the month it covers). A host hook, so Projections never imports Rent: with
 * the plugin off nothing is read and both maps are empty.
 */
export function useRentByMonth(userId: string | undefined, months: readonly string[]) {
  const on = isModuleOn("rent")
  const user = on ? userId : undefined
  const leasesQuery = useLeases(user)
  const movementsQuery = useCompanyMovements(user)
  const { data: leases } = leasesQuery
  const { data: movements } = movementsQuery
  const key = months.join(",")
  const figures = useMemo(() => {
    if (!on || !leases || !movements) return null
    const by = rentByMonth({ leases, movements: movements as RentMovement[], months: key ? key.split(",") : [], today: isoDate(new Date()) })
    const pick = (f: "expected" | "received") => Object.fromEntries(Object.entries(by).map(([m, v]) => [m, v[f]]))
    return { expected: pick("expected"), received: pick("received") }
  }, [on, leases, movements, key])
  return { expected: figures?.expected ?? NONE, received: figures?.received ?? NONE, queries: on ? [leasesQuery, movementsQuery] : [] }
}
