import { PageLoader } from "@alter-ego/ui/page/page-state"
import { Suspense } from "react"

import { CompanyExpensesShell } from "@/components/company-expenses/company-expenses-shell"

export const metadata = { title: "Costs" }

export default function CostsPage() {
  return (
    <Suspense fallback={<PageLoader />}>
      <CompanyExpensesShell />
    </Suspense>
  )
}
