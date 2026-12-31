import { useState } from "react"

/**
 * The record as it was when its dialog opened. A refetch hands the dialog a newer one while it is
 * open: resetting on that would drop what is typed, and comparing with it would write the old values back.
 */
export function useAsOpened<T extends { id: string }>(open: boolean, record: T | null | undefined): T | null | undefined {
  const [held, setHeld] = useState({ open, record })
  const next = open && held.open && held.record?.id === record?.id ? held.record : record
  if (held.open !== open || held.record !== next) setHeld({ open, record: next })
  return next
}
