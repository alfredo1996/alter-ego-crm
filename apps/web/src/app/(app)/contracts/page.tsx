import { PageLoader } from "@alter-ego/ui/page/page-state"
import { Suspense } from "react"

import { ContractTimeline } from "@/components/crm/contract-timeline"

export const metadata = { title: "Contracts" }

// useSearchParams (the view is in the address) needs a Suspense boundary to prerender.
export default function ContractsPage() {
  return (
    <Suspense fallback={<PageLoader />}>
      <ContractTimeline />
    </Suspense>
  )
}
