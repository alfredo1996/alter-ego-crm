/** What a tenant or a lease still lacks, in words. A detail is optional to save and shown as "not set" until it is known. */
import type { Lease, Tenant } from "./types"

/** What can be missing, as the code the page words in its language (the MCP keeps these English words). */
export type NotSetItem = "room" | "tax ID" | "residence"

type TenantDetails = Pick<Tenant, "taxId" | "street" | "postcode" | "city" | "country">

/**
 * The tenant's missing invoice details, in the order the page prints them. A half-filled address is still
 * "residence": it is incomplete for an invoice. Province never counts, it is optional by nature.
 */
export function tenantNotSet(t: TenantDetails): ("tax ID" | "residence")[] {
  const out: ("tax ID" | "residence")[] = []
  if (!t.taxId) out.push("tax ID")
  if (!t.street || !t.postcode || !t.city || !t.country) out.push("residence")
  return out
}

/** The lease's room first, then the tenant's details. */
export const leaseNotSet = (l: Pick<Lease, "room">, t: TenantDetails | undefined): NotSetItem[] => [...(l.room ? [] : (["room"] as const)), ...(t ? tenantNotSet(t) : [])]

/** " · Room 2" for a room, "" for none: the joiner of subtitles and labels that must never print null. */
export const roomPart = (room: string | null | undefined, sep = " · ") => (room ? `${sep}${room}` : "")
