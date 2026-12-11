"use client"

import { ImportProgressIndicator } from "./components/import-progress-indicator"
import { QuickAddFab } from "./components/quick-add-fab"

/** What finance floats over every page: the phone's New Transaction button and the import progress indicator. */
export function FinanceOverlays() {
  return (
    <>
      {/* It adds a Personal Finance transaction, so its button wears Finance's blue on every page. */}
      <div data-area="finance" data-take-area className="contents">
        <QuickAddFab />
      </div>
      <ImportProgressIndicator />
    </>
  )
}
