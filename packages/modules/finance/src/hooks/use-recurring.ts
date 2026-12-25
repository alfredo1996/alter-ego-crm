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

// Two pages can mount before the first run is done: they share it, so a bill is not posted twice.
let posting: Promise<Transaction[]> | null = null

/** Posts the due recurring payments, once a day, from whichever page opens first. */
export function useGenerateDue(userId: string | undefined) {
  const queryClient = useQueryClient()
  const { mutate } = useMutation({
    mutationFn: () => {
      const key = `alter-ego-generate-due-${isoDate(new Date())}`
      posting ??= getBackend()
        .db.generateDue(userId!, new Date())
        // Here, not in a mutate() callback: that one is dropped if the page is left before the run ends.
        .then((generated) => {
          localStorage.setItem(key, "1")
          return generated
        })
        .finally(() => {
          posting = null
        })
      return posting
    },
    onSuccess: (generated) => {
      // The next dates moved, even when another device had posted the transactions already.
      queryClient.invalidateQueries({ queryKey: RECURRING_KEY })
      if (generated.length > 0) {
        for (const key of ["transactions", "accounts", "dashboard", "reports"]) {
          queryClient.invalidateQueries({ queryKey: [key] })
        }
      }
    },
  })

  useEffect(() => {
    if (userId && !localStorage.getItem(`alter-ego-generate-due-${isoDate(new Date())}`)) mutate()
  }, [userId, mutate])
}
