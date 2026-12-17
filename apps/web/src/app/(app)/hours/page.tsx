import { PageLoader } from "@alter-ego/ui/page/page-state"
import { Suspense } from "react"

import { HoursPage } from "@/components/crm/hours-page"

export const metadata = { title: "Hours" }

// useSearchParams (the week's ?week=) needs a Suspense boundary to prerender.
export default function Page() {
  return (
    <Suspense fallback={<PageLoader />}>
      <HoursPage />
    </Suspense>
  )
}
