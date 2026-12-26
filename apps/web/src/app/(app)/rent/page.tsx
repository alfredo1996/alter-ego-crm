import { PageLoader } from "@alter-ego/ui/page/page-state"
import { Suspense } from "react"

import { RentRoute } from "@/components/rent/rent-route"

export const metadata = { title: "Rent" }

export default function RentPage() {
  return (
    <Suspense fallback={<PageLoader />}>
      <RentRoute />
    </Suspense>
  )
}
