import { PageLoader } from "@alter-ego/ui/page/page-state"
import { Suspense } from "react"

import { DeadlinesShell } from "@/components/deadlines/deadlines-shell"

export const metadata = { title: "Deadlines" }

// useSearchParams (the view is in the address) needs a Suspense boundary to prerender.
export default function DeadlinesPage() {
  return (
    <Suspense fallback={<PageLoader />}>
      <DeadlinesShell />
    </Suspense>
  )
}
