import * as React from "react"

/**
 * An overlay's `onCloseAutoFocus` that gives focus back to what had it before. Radix returns it
 * only to a `Trigger`, and most dialogs open from their caller's state. The caller's own handler
 * runs first: if it prevents the default, it has chosen the target.
 */
export function useReturnFocus(onCloseAutoFocus?: (event: Event) => void) {
  // Read while rendering: an `autoFocus` field has taken focus by the time any effect runs.
  const [opener] = React.useState(() => {
    const focused = document.activeElement as HTMLElement | null
    // A menu item is gone with its menu: the menu's button takes the focus instead.
    const menu = focused?.closest('[role="menu"]')
    return (menu && document.getElementById(menu.getAttribute("aria-labelledby") ?? "")) || focused
  })
  return (event: Event) => {
    onCloseAutoFocus?.(event)
    if (event.defaultPrevented || !opener?.isConnected || opener === document.body) return
    event.preventDefault()
    opener.focus()
  }
}
