"use client"

import { StatusPill, TagChip } from "@alter-ego/ui/page/status-pill"
import { Checkbox } from "@alter-ego/ui/ui/checkbox"
import { cn } from "@alter-ego/ui/utils"
import { Check } from "lucide-react"
import { useTranslations } from "next-intl"

import { ContractLink } from "@/components/entity-link"
import { engagementLabel } from "@/lib/engagements"
import { shortDay } from "@/lib/solutions"
import { isTaskOverdue, statusOf } from "@/lib/tasks"

import type { Engagement, Task } from "@/types"

/** A task's pill: sentence case like every pill here ("In progress" billing), where the board's headings are Title Case. */
const TASK_PILL = {
  todo: { tone: "neutral" },
  doing: { tone: "warning" },
  done: { tone: "success" },
} as const

/** A task as a checklist row: done box, title (it opens the task), labels and contract, due date and column. */
export function TaskRow({
  task,
  contract,
  onToggle,
  onOpen,
}: {
  task: Task
  contract: Engagement | undefined
  onToggle: (done: boolean) => void
  onOpen: () => void
}) {
  const t = useTranslations()
  const status = statusOf(task)
  const overdue = isTaskOverdue(task)
  return (
    <li className="flex items-start gap-3 px-[18px] py-3.5 sm:px-[22px]">
      <Checkbox
        className="mt-0.5"
        checked={task.isDone}
        aria-label={t(task.isDone ? "clientPage.task.reopen" : "clientPage.task.complete", { title: task.title })}
        onCheckedChange={(checked) => onToggle(checked === true)}
      />
      <div className="flex min-w-0 flex-1 flex-col gap-1.5 sm:flex-row sm:items-start sm:justify-between sm:gap-4">
        <div className="flex min-w-0 flex-col gap-1.5">
          <button
            type="button"
            aria-haspopup="dialog"
            onClick={onOpen}
            className={cn(
              "rounded-sm text-left text-[15px] font-medium [overflow-wrap:anywhere] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2",
              task.isDone && "text-muted-foreground",
            )}
          >
            {task.title}
          </button>
          {(task.labels.length > 0 || contract) && (
            <div className="flex flex-wrap items-center gap-1.5 text-meta text-subtle-foreground">
              {task.labels.map((label) => (
                <TagChip key={label}>{label}</TagChip>
              ))}
              {contract && <ContractLink id={contract.id} className="[overflow-wrap:anywhere]">{engagementLabel(contract)}</ContractLink>}
            </div>
          )}
        </div>
        <div className="flex shrink-0 items-center gap-3 max-sm:flex-row-reverse max-sm:justify-end">
          {task.dueDate && (
            <span className={cn("font-mono text-meta whitespace-nowrap", overdue ? "font-medium text-destructive" : "text-subtle-foreground")}>
              {t(overdue ? "clientPage.task.overdue" : "clientPage.task.due", { date: shortDay(task.dueDate) })}
            </span>
          )}
          <StatusPill tone={TASK_PILL[status].tone}>
            {status === "done" && <Check aria-hidden className="mr-1 size-3" />}
            {t(`clientPage.task.pill.${status}`)}
          </StatusPill>
        </div>
      </div>
    </li>
  )
}
