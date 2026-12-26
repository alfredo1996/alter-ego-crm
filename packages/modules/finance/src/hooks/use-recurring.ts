"use client"

import { isoDate } from "@alter-ego/kernel/dates"
import { useMutation, useQueryClient } from "@tanstack/react-query"
import { useEffect } from "react"

import { getBackend } from "../host"
import {
  createListHook,
  createMutationHook,
  createUpdateHook,
  createDeleteHook,
} from "./create-crud-hooks"

import type { CreateRecurringTransactionInput, Transaction, UpdateRecurringTransactionInput } from "../types"

const RECURRING_KEY = ["recurring"] as const

export const useRecurring = createListHook(
  RECURRING_KEY,
  (userId) => getBackend().db.getRecurringTransactions(userId),
)

export const useCreateRecurring = createMutationHook<CreateRecurringTransactionInput>(
  RECURRING_KEY,
  (userId, input) => getBackend().db.createRecurringTransaction(userId, input),
  [["transactions"], ["dashboard"]],
)

export const useUpdateRecurring = createUpdateHook<UpdateRecurringTransactionInput>(
  RECURRING_KEY,
  (userId, recurringId, input) =>
    getBackend().db.updateRecurringTransaction(userId, recurringId, input),
  [["dashboard"], ["reports"]],
)

export const useDeleteRecurring = createDeleteHook(
  RECURRING_KEY,
  (userId, recurringId) =>
    getBackend().db.deleteRecurringTransaction(userId, recurringId),
  [["transactions"], ["dashboard"]],
)

// Two pages can mount before a person's first run is done: they share it, so a bill is not posted twice.
const posting = new Map<string, Promise<{ posted: Transaction[]; due: boolean }>>()

// The mark is the person's own: the next one to sign in on this browser still gets a run.
const dueMark = (userId: string) => `alter-ego-generate-due-${userId}-${isoDate(new Date())}`

/**
 * Resolves once the run in progress is over, whatever its outcome. A run that never ends (no network)
 * is waited for half a minute, then whoever asked goes on with the figures as they are.
 */
export const duePosted = (userId: string) =>
  new Promise<void>((resolve) => {
    const run = posting.get(userId)
    if (!run) return resolve()
    const timer = setTimeout(resolve, 30_000)
    const done = () => {
      clearTimeout(timer)
      resolve()
    }
    run.then(done, done)
  })

/** Posts the due recurring payments, once a day, from whichever page opens first. */
export function useGenerateDue(userId: string | undefined) {
  const queryClient = useQueryClient()
  const { mutate } = useMutation({
    mutationFn: () => {
      const key = dueMark(userId!)
      let run = posting.get(userId!)
      if (!run) {
        const db = getBackend().db
        run = queryClient
          // The rules as the page's lists saw them, read before the run (the same read as useRecurring).
          .ensureQueryData({ queryKey: [...RECURRING_KEY, userId], queryFn: () => db.getRecurringTransactions(userId!) })
          .then(async (rules) => {
            const now = new Date()
            // ponytail: a rule already moved on in this read counts as not due, though another device
            // may have posted it between the page's account read and this one; a reload shows it.
            const due = rules.some((r) => r.isActive && r.nextDueDate <= now && !(r.endDate && r.nextDueDate > r.endDate))
            const posted = await db.generateDue(userId!, now)
            // Here, not in a mutate() callback: that one is dropped if the page is left before the run ends.
            localStorage.setItem(key, "1")
            return { posted, due }
          })
          .finally(() => {
            posting.delete(userId!)
          })
        posting.set(userId!, run)
      }
      return run
    },
    onSettled: (result, error) => {
      // The next dates moved, even when another device had posted the transactions already.
      queryClient.invalidateQueries({ queryKey: RECURRING_KEY })
      // A rule that was due was posted by this run or by another tab or device, and a run that
      // failed may have posted some first. With nothing due, the money is not read again.
      if (error || result?.due || result?.posted.length) {
        for (const key of ["transactions", "accounts", "dashboard", "reports"]) {
          queryClient.invalidateQueries({ queryKey: [key] })
        }
      }
    },
  })

  useEffect(() => {
    if (userId && !localStorage.getItem(dueMark(userId))) mutate()
  }, [userId, mutate])
}
