"use client"

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { useTranslations } from "next-intl"

import { runsIn, withoutMonth } from "./rent"
import { fullMonth } from "./words"

import type { RentAdapter } from "./adapter"
import type { AgreedMonth, CreateLeaseInput, CreateTenantInput, UpdateLeaseInput, UpdateTenantInput } from "./types"

/** A change to a lease's agreed months: what to lay over a month's amount and note, or null to drop the month. */
export type AgreedChange = Record<string, Partial<AgreedMonth> | null>

/** Everything the page reads and writes, over the `db` the app hands in. */
export function useRent(db: RentAdapter, userId: string) {
  const queryClient = useQueryClient()
  const tenants = useQuery({ queryKey: ["rent", "tenants", userId], queryFn: () => db.getTenants(userId) })
  const leases = useQuery({ queryKey: ["rent", "leases", userId], queryFn: () => db.getLeases(userId) })
  const onSuccess = () => queryClient.invalidateQueries({ queryKey: ["rent"] })
  const t = useTranslations("rent")

  /** The stored agreed months with `change` applied. The map is written whole, and chat may have added to it since the page read. */
  const agreedWith = async (leaseId: string, change: AgreedChange) => {
    // A refused read is an empty list, and the page holds at least this lease.
    const stored = await db.getLeases(userId).catch(() => [])
    if (stored.length === 0) throw new Error(t("errors.unread"))
    const lease = stored.find((l) => l.id === leaseId)
    if (!lease) throw new Error(t("errors.gone"))
    let months = lease.agreedMonths
    for (const [month, edit] of Object.entries(change)) {
      if (!edit) {
        months = withoutMonth(months, month)
        continue
      }
      if (!runsIn(lease, month)) throw new Error(t("errors.notRunning", { month: fullMonth(month) }))
      const agreed: Partial<AgreedMonth> = { ...months[month], ...edit }
      // The note alone, for a month chat no longer agrees.
      if (agreed.amount === undefined) throw new Error(t("errors.notAgreed", { month: fullMonth(month) }))
      months = { ...months, [month]: { amount: agreed.amount, note: agreed.note ?? "" } }
    }
    // The schema's cap (schemas.ts), on what is stored.
    if (Object.keys(months).length > 24) throw new Error(t("errors.tooManyAgreed"))
    return months
  }

  return {
    tenants,
    leases,
    createTenant: useMutation({ mutationFn: (input: CreateTenantInput) => db.createTenant(userId, input), onSuccess }),
    updateTenant: useMutation({ mutationFn: (a: { id: string; input: UpdateTenantInput }) => db.updateTenant(userId, a.id, a.input), onSuccess }),
    createLease: useMutation({ mutationFn: (input: CreateLeaseInput) => db.createLease(userId, input), onSuccess }),
    updateLease: useMutation({
      mutationFn: async (a: { id: string; input: UpdateLeaseInput; agreed?: AgreedChange }) =>
        db.updateLease(userId, a.id, a.agreed && Object.keys(a.agreed).length > 0 ? { ...a.input, agreedMonths: await agreedWith(a.id, a.agreed) } : a.input),
      onSuccess,
    }),
  }
}
