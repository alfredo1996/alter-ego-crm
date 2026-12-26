"use client"

import { Button } from "@alter-ego/ui/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@alter-ego/ui/ui/dialog"
import { cn } from "@alter-ego/ui/utils"
import { ChevronDown, Plus } from "lucide-react"
import { useTranslations } from "next-intl"
import { useState } from "react"

import { Section } from "@/components/contract/section"
import { NewTaskForm, newTaskInitial } from "@/components/crm/task-board"
import { TaskDetailDialog } from "@/components/crm/task-detail-dialog"
import { TaskRow } from "@/components/crm/task-row"
import { useCreateTask, useUpdateTask } from "@/hooks/use-tasks"
import { sortTasks } from "@/lib/tasks"

import type { Client, Engagement, Task } from "@/types"

/** The contract's tasks: open ones, done ones folded, and Add Task prefilled with the contract. */
export function ContractTasks({ userId, engagement, clients, engagements, tasks }: {
  userId: string | undefined
  engagement: Engagement
  clients: Client[]
  engagements: Engagement[]
  /** Every task: the detail dialog offers every label. */
  tasks: Task[]
}) {
  const t = useTranslations()
  const create = useCreateTask(userId)
  const update = useUpdateTask(userId)
  const [adding, setAdding] = useState(false)
  const [openId, setOpenId] = useState<string | null>(null)
  const [showDone, setShowDone] = useState(false)
  const own = sortTasks(tasks.filter((k) => k.engagementId === engagement.id))
  const open = own.filter((k) => !k.isDone)
  const done = own.filter((k) => k.isDone)

  return (
    <Section
      id="tasks"
      title={t("nav.item.tasks")}
      description={t("clientPage.tasksDesc", { open: open.length, done: done.length })}
      actions={
        <Button variant="ghost" className="-mr-3 pointer-coarse:min-h-11" onClick={() => setAdding(true)}>
          <Plus aria-hidden /> {t("clientPage.addTask")}
        </Button>
      }
    >
      {own.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t("contractPage.tasks.none")}</p>
      ) : (
        <div className="-mx-[18px] flex flex-col sm:-mx-[22px]">
          <ul className="divide-y divide-hairline">
            {[...open, ...(showDone ? done : [])].map((task) => (
              <TaskRow
                key={task.id}
                task={task}
                contract={undefined}
                onToggle={(isDone) => update.mutate({ id: task.id, input: { isDone } })}
                onOpen={() => setOpenId(task.id)}
              />
            ))}
          </ul>
          {done.length > 0 && (
            <button
              type="button"
              aria-expanded={showDone}
              onClick={() => setShowDone(!showDone)}
              className="flex min-h-11 items-center gap-2 px-[18px] text-left text-sm text-subtle-foreground hover:text-foreground sm:px-[22px]"
            >
              <ChevronDown aria-hidden className={cn("size-4", showDone && "rotate-180")} />
              {showDone ? t("clientPage.hideDone") : t("clientPage.showDone", { n: done.length })}
            </button>
          )}
        </div>
      )}
      <Dialog open={adding} onOpenChange={setAdding}>
        <DialogContent size="sm">
          <DialogHeader>
            <DialogTitle>{t("clientPage.newTask")}</DialogTitle>
            <DialogDescription>{t("clientPage.newTaskHint")}</DialogDescription>
          </DialogHeader>
          {/* Mounted only while open, so every opening starts from a blank form. */}
          <NewTaskForm
            clients={clients}
            engagements={engagements}
            initial={newTaskInitial(clients, engagements, engagement.clientId, engagement.id)}
            isPending={create.isPending}
            onCancel={() => setAdding(false)}
            onSubmit={(input) => create.mutate(input, { onSuccess: () => setAdding(false) })}
          />
        </DialogContent>
      </Dialog>
      <TaskDetailDialog
        userId={userId}
        task={tasks.find((k) => k.id === openId) ?? null}
        clients={clients}
        engagements={engagements}
        allLabels={[...new Set(tasks.flatMap((k) => k.labels))].sort()}
        onClose={() => setOpenId(null)}
      />
    </Section>
  )
}
