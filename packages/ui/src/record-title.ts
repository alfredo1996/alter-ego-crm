"use client"

import { useEffect, useSyncExternalStore } from "react"

// The name of the record a detail page shows, for the tab's title. In the kit, so a module package's page can say it too.
let current: string | null = null
const listeners = new Set<() => void>()
const set = (name: string | null) => {
  current = name
  listeners.forEach((listener) => listener())
}
const subscribe = (listener: () => void) => {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

/** A detail page says its record's name while it is on screen; nothing while it loads. */
export function useRecordTitle(name: string | null | undefined): void {
  useEffect(() => {
    if (!name) return
    set(name)
    return () => set(null)
  }, [name])
}

export const useCurrentRecordTitle = () => useSyncExternalStore(subscribe, () => current, () => null)
