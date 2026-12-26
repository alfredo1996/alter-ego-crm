import { PageLoader } from "@alter-ego/ui/page/page-state"
import { Suspense } from "react"

import { TaskBoard } from "@/components/crm/task-board"

export const metadata = { title: "Tasks" }

// useSearchParams (the view is in the address) needs a Suspense boundary to prerender.
export default function TasksPage() {
  return (
    <Suspense fallback={<PageLoader />}>
      <TaskBoard />
    </Suspense>
  )
}
