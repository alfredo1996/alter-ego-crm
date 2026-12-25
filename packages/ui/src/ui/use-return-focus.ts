import * as React from "react"

/**
 * An overlay's `onCloseAutoFocus` that gives focus back to what had it before. Radix returns it
 * only to a `Trigger`, and most dialogs open from their caller's state. The caller's own handler
 * runs first: if it prevents the default, it has chosen the target.
 */
export function useReturnFocus(onCloseAutoFocus?: (event: Event) => void) {
  // Read while rendering: an `autoFocus` field has taken focus by the time any effect runs.
  const [opener] = React.useState(() => document.activeElement as HTMLElement | null)
  return (event: Event) => {
    onCloseAutoFocus?.(event)
    if (event.defaultPrevented || !opener?.isConnected || opener === document.body) return
    event.preventDefault()
    opener.focus()
  }
}
