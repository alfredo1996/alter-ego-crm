import { ToastAction } from "@alter-ego/ui/ui/toast"
import { toast } from "@alter-ego/ui/use-toast"
import { cn } from "@alter-ego/ui/utils"
import Link from "next/link"

import { isModuleOn } from "@/modules"

import type { Translator } from "@/lib/translate"
import type { ReactNode } from "react"

/**
 * A contract's or a client's name, opening its page. Host, not Consulting: the accounting pages use it too.
 * No id (a deleted record, a page that is presenting) or Consulting off, and it is the same text, no link.
 * On a touch screen the padding makes a 44 px target, as the app's other text links do (billing-shell's LINK);
 * two names stacked one over the other pass pointer-coarse:my-0, so their targets do not cover each other.
 * Its click and keys stay its own, so a row that opens on either does not.
 */
interface EntityLinkProps {
  id: string | null | undefined
  children: ReactNode
  className?: string
}

const LINK =
  "relative rounded-sm underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring pointer-coarse:-my-3 pointer-coarse:inline-block pointer-coarse:py-3"

function EntityLink({ base, id, children, className }: EntityLinkProps & { base: "/contracts" | "/clients" }) {
  if (!id || !isModuleOn("consulting")) return <span className={className}>{children}</span>
  return (
    <Link data-entity-link href={`${base}/${id}`} className={cn(LINK, className)} onClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()}>
      {children}
    </Link>
  )
}

export function ContractLink(props: EntityLinkProps) {
  return <EntityLink base="/contracts" {...props} />
}

export function ClientLink(props: EntityLinkProps) {
  return <EntityLink base="/clients" {...props} />
}

/** A contract was just created and the page stays where it is: the way to it. */
export function toastContractCreated(t: Translator, id: string) {
  const open = t("consulting.common.openContract")
  toast({
    title: t("consulting.common.contractCreated"),
    action: (
      <ToastAction asChild altText={open}>
        <Link href={`/contracts/${id}`}>{open}</Link>
      </ToastAction>
    ),
  })
}
