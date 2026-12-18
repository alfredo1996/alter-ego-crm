import { PageLoader } from "@alter-ego/ui/page/page-state"
import { Suspense } from "react"

import { ProjectionsShell } from "@/components/projections/projections-shell"

export const metadata = { title: "Projections" }

export default function ProjectionsPage() {
  return (
    <Suspense fallback={<PageLoader />}>
      <ProjectionsShell />
    </Suspense>
  )
}
