import { isoDate } from "@alter-ego/kernel/dates"
import { rentByMonth } from "@alter-ego/rent/rent"

import { getServerDb } from "@/lib/backend/server-db"
import { isModuleOn } from "@/modules"

import type { RentMovement } from "@alter-ego/rent/rent"

/**
 * The rent the planning tools add, by month: what the leases ask for and what was received, as plain numbers.
 * Host code: Consulting's engine takes the figures and never learns where they come from. Null with Rent left out,
 * so nothing is read and every reply stays as it was.
 */
export async function planRent(userId: string, months: string[]): Promise<{ expected: Record<string, number>; received: Record<string, number> } | null> {
  if (!isModuleOn("rent")) return null
  const db = getServerDb()
  const [leases, movements] = await Promise.all([db.getLeases(userId), db.getCompanyMovements(userId)])
  const by = rentByMonth({ leases, movements: movements as RentMovement[], months, today: isoDate(new Date()) })
  return {
    expected: Object.fromEntries(months.map((m) => [m, by[m].expected])),
    received: Object.fromEntries(months.map((m) => [m, by[m].received])),
  }
}
