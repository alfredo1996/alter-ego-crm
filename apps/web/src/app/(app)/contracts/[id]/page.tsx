import { use } from "react"

import { ContractPage } from "@/components/contract/contract-page"

export const metadata = { title: "Contract" }

export default function ContractRoute({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params)
  return <ContractPage contractId={id} />
}
