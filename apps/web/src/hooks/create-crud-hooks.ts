"use client"

import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query"
import { useTranslations } from "next-intl"

/**
 * Creates a standard list query hook that fetches data for a given userId.
 */
export function createListHook<T>(
  key: readonly string[],
  fetcher: (userId: string) => Promise<T[]>,
) {
  return function useList(userId: string | undefined) {
    return useQuery({
      queryKey: [...key, userId],
      queryFn: () => fetcher(userId!),
      enabled: !!userId,
    })
  }
}

/**
 * Creates a standard mutation hook with automatic query invalidation.
 * @param key - primary query key to invalidate
 * @param mutator - the backend mutation function
 * @param extraInvalidations - additional query keys to invalidate on success
 */
export function createMutationHook<TInput, TResult = unknown>(
  key: readonly string[],
  mutator: (userId: string, input: TInput) => Promise<TResult>,
  extraInvalidations?: readonly (readonly string[])[],
) {
  return function useMutationHook(userId: string | undefined) {
    const queryClient = useQueryClient()
    return useMutation({
      mutationFn: (input: TInput) => mutator(userId!, input),
      onSuccess: () => {
        queryClient.invalidateQueries({ queryKey: [...key, userId] })
        if (extraInvalidations) {
          for (const inv of extraInvalidations) {
            queryClient.invalidateQueries({ queryKey: [...inv] })
          }
        }
      },
    })
  }
}

/**
 * Creates a mutation hook for update operations where the input is { id, input }.
 *
 * `reader` lets the input be a function of the stored record, for what is saved whole (a list) or only
 * on what was shown: the list is read again past the cache, the record handed over, and what comes back
 * (or what it resolves to, if it reads more first) is written. `null` writes nothing. A failed or empty
 * read (a refused one is an empty list), a record that is gone and a function that rejects throw, so
 * nothing is written. Resolves to whether it wrote.
 */
export function createUpdateHook<TInput, TItem extends { id: string } = never>(
  key: readonly string[],
  mutator: (userId: string, id: string, input: TInput) => Promise<unknown>,
  extraInvalidations?: readonly (readonly string[])[],
  reader?: (userId: string) => Promise<TItem[]>,
) {
  return function useUpdateHook(userId: string | undefined) {
    const queryClient = useQueryClient()
    const t = useTranslations()
    return useMutation({
      mutationFn: async ({ id, input }: { id: string; input: TInput | ((stored: TItem) => TInput | null | Promise<TInput | null>) }) => {
        let write = input as TInput | null
        if (typeof input === "function") {
          const list = await reader!(userId!).catch((): TItem[] => [])
          if (list.length === 0) throw new Error(t("lists.unread"))
          // The page shows the record as it is now, written or not, but only once the function has read
          // what it needs: shown before a failed read, the next click would compare it with itself.
          const show = () => queryClient.setQueryData([...key, userId], list)
          const stored = list.find((item) => item.id === id)
          if (!stored) {
            show()
            throw new Error(t("lists.gone"))
          }
          // A refusal thrown at once has nothing left to read, and says to open the window again to see the record.
          let answer: TInput | null | Promise<TInput | null>
          try {
            answer = (input as (stored: TItem) => TInput | null | Promise<TInput | null>)(stored)
          } catch (e) {
            show()
            throw e
          }
          write = await answer
          show()
        }
        if (write === null) return false
        await mutator(userId!, id, write)
        return true
      },
      // Returned, so the mutation stays pending until the list is refetched: a dialog left open
      // on the item (Amend Contract after a Remove) must not write again from the copy before it.
      onSuccess: () => {
        if (extraInvalidations) {
          for (const inv of extraInvalidations) {
            queryClient.invalidateQueries({ queryKey: [...inv] })
          }
        }
        return queryClient.invalidateQueries({ queryKey: [...key, userId] })
      },
    })
  }
}

/**
 * Creates a mutation hook for delete operations (takes a single ID string).
 */
export function createDeleteHook(
  key: readonly string[],
  mutator: (userId: string, id: string) => Promise<unknown>,
  extraInvalidations?: readonly (readonly string[])[],
) {
  return function useDeleteHook(userId: string | undefined) {
    const queryClient = useQueryClient()
    return useMutation({
      mutationFn: (id: string) => mutator(userId!, id),
      onSuccess: () => {
        queryClient.invalidateQueries({ queryKey: [...key, userId] })
        if (extraInvalidations) {
          for (const inv of extraInvalidations) {
            queryClient.invalidateQueries({ queryKey: [...inv] })
          }
        }
      },
    })
  }
}
