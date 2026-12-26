import { ContentCard } from "@alter-ego/ui/page/content-card"
import { SectionHeader } from "@alter-ego/ui/page/section-header"

import type { ReactNode } from "react"

/** One of the page's sections, as On This Page links to it. */
export function Section({ id, title, description, actions, children }: {
  id: string
  title: string
  description?: ReactNode
  actions?: ReactNode
  children: ReactNode
}) {
  return (
    <section id={id} aria-labelledby={`${id}-title`} className="scroll-mt-20">
      <ContentCard as="div" className="flex min-w-0 flex-col gap-4">
        <SectionHeader id={`${id}-title`} title={title} description={description} actions={actions} />
        {children}
      </ContentCard>
    </section>
  )
}
