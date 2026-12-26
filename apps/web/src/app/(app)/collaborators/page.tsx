import { PageLoader } from "@alter-ego/ui/page/page-state"
import { Suspense } from "react"

import { CollaboratorsShell } from "@/components/crm/collaborators-shell"

export const metadata = { title: "Collaborators" }

// useSearchParams (the view is in the address) needs a Suspense boundary to prerender.
export default function CollaboratorsPage() {
  return (
    <Suspense fallback={<PageLoader />}>
      <CollaboratorsShell />
    </Suspense>
  )
}
