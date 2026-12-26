"use client"

import { StatusPill } from "@alter-ego/ui/page/status-pill"
import { Button } from "@alter-ego/ui/ui/button"
import { cn } from "@alter-ego/ui/utils"
import { Plus } from "lucide-react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { useTranslations } from "next-intl"
import { useState } from "react"

import { Section } from "@/components/contract/section"
import { SolutionFormDialog } from "@/components/crm/solution-form-dialog"
import { solutionFor } from "@/lib/contract-timeline"
import { engagementLabel } from "@/lib/engagements"
import { SOLUTION_STATUS, stepContract, stepWhen } from "@/lib/solutions"

import type { Client, Engagement, Opportunity, Solution, SolutionStep } from "@/types"

/** Whether this contract pays the step, itself or through the deal it was won from. */
export const paysStep = (step: SolutionStep, engagementId: string, opportunities: Opportunity[]) => {
  const p = stepContract(step, opportunities)
  return p?.type === "contract" && p.id === engagementId
}

/** The timeline's pick: a step this contract pays comes first, then the solution written on it. */
export const solutionOf = (engagementId: string, solutions: Solution[], opportunities: Opportunity[]) => {
  const id = solutionFor({ type: "contract", id: engagementId }, solutions, opportunities)?.id
  return solutions.find((s) => s.id === id)
}

/** The solution this contract builds or pays a step of, with its road; with none, a link to create one. */
export function ContractSolution({ userId, engagement, solutions, clients, engagements, opportunities }: {
  userId: string | undefined
  engagement: Engagement
  solutions: Solution[]
  clients: Client[]
  engagements: Engagement[]
  opportunities: Opportunity[]
}) {
  const t = useTranslations()
  const router = useRouter()
  const [creating, setCreating] = useState(false)
  const solution = solutionOf(engagement.id, solutions, opportunities)

  if (!solution) {
    return (
      <>
        <Button variant="link" className="h-11 justify-start px-0" onClick={() => setCreating(true)}>
          <Plus aria-hidden /> {t("contractPage.solution.create")}
        </Button>
        <SolutionFormDialog
          open={creating}
          solution={null}
          solutions={solutions}
          clientId={engagement.clientId}
          userId={userId}
          clients={clients}
          engagements={engagements}
          onClose={() => setCreating(false)}
          onCreated={(id) => router.push(`/solutions/${id}`)}
        />
      </>
    )
  }

  const payer = (step: SolutionStep): string => {
    const p = stepContract(step, opportunities)
    if (!p) return t("contractPage.solution.nobody")
    if (p.type === "opportunity") {
      const o = opportunities.find((x) => x.id === p.id)
      return o ? t("contractPage.solution.notSigned", { name: o.title }) : t("solutionPage.road.opportunityGone")
    }
    const c = engagements.find((x) => x.id === p.id)
    if (!c) return t("solutionPage.road.contractGone")
    return `${c.id === engagement.id ? t("contractPage.solution.thisContract") : engagementLabel(c)} · ${stepWhen(step, t)}`
  }
  const now = solution.steps.findIndex((s) => s.state === "now")
  const paid = solution.steps.findIndex((s) => paysStep(s, engagement.id, opportunities))
  // "Step 2 of 4" for the step under way; a contract paying a later one says which it pays.
  const pays = paid >= 0 && (now < 0 || !paysStep(solution.steps[now], engagement.id, opportunities))
  const position =
    solution.steps.length === 0 ? t("contractPage.solution.noSteps")
    : pays ? t("contractPage.solution.paysFor", { n: paid + 1, total: solution.steps.length })
    : now >= 0 ? t("solutionPage.road.stepOf", { n: now + 1, total: solution.steps.length })
    : t("solutionPage.road.steps", { n: solution.steps.length })

  return (
    <Section id="solution" title={t("contractPage.solution.title")} description={t("contractPage.solution.desc")}>
      <div className="flex flex-col gap-1.5">
        <div className="flex flex-wrap items-center gap-2.5">
          <Link href={`/solutions/${solution.id}`} className="text-base font-semibold underline underline-offset-4 [overflow-wrap:anywhere]">
            {solution.name}
          </Link>
          <StatusPill tone={SOLUTION_STATUS[solution.status].tone}>{t(`solutions.status.${solution.status}`)}</StatusPill>
          <span className="text-meta text-muted-foreground">{position}</span>
        </div>
        {solution.target && <p className="text-sm text-subtle-foreground [overflow-wrap:anywhere]">{solution.target}</p>}
      </div>
      {solution.steps.length > 0 && (
        <ol className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {solution.steps.map((step, i) => (
            <li
              key={i}
              aria-current={step.state === "now" ? "step" : undefined}
              className={cn(
                "flex min-w-0 flex-col gap-1 rounded-lg border p-2.5 [overflow-wrap:anywhere]",
                (step.state === "next" || step.state === "later") && "border-dashed",
                step.state === "now" && "border-info/40 bg-info-soft/60",
              )}
            >
              <span className="text-meta font-semibold">{t(`solutionPage.state.${step.state}`)}</span>
              <span className="text-[15px] font-semibold">{step.title}</span>
              <span className="text-[13px] text-muted-foreground">{payer(step)}</span>
            </li>
          ))}
        </ol>
      )}
    </Section>
  )
}
