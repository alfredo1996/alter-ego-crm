"use client"

import { useEffect, useRef } from "react"

/**
 * Opens the record a link names, `?open=<id>`, once the list has loaded: how Back from an invoice
 * file returns to the cost or invoice it came from. `open` reports nothing; a missing id opens
 * nothing. The query is dropped either way, so a reload does not reopen it. Another `key` reads a
 * link of its own, with the rest of its query in `query`. A page whose filters are in the address
 * passes `drop`, to remove its own key and keep the rest.
 */
export function useOpenFromQuery(
  ready: boolean,
  open: (id: string, query: URLSearchParams) => void,
  key = "open",
  drop = () => window.history.replaceState(null, "", window.location.pathname),
): void {
  const done = useRef(false)
  useEffect(() => {
    if (!ready || done.current) return
    const query = new URLSearchParams(window.location.search)
    const id = query.get(key)
    if (!id) return
    done.current = true
    open(id, query)
    drop()
  })
}
