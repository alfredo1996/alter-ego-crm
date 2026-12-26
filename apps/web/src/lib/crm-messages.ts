import { useTranslations } from "next-intl"
import { useMemo } from "react"

import type { CrmMessages } from "@/types/schemas"

/**
 * The words a Consulting schema puts in its errors, from the catalog's `consulting.schema` section, in the app's
 * language. A form builds its schema from them (`clientSchemas(useCrmMessages()).create`); the adapters and the
 * MCP tools keep the English constants of types/schemas.ts.
 */
// ponytail: the keys below are plain strings to the compiler (33 of them make one union too wide for it to check);
// the catalog scan in messages/__tests__ checks each one exists, and crm-messages.test.ts checks the English.
export function crmMessages(t: (key: string, values?: Record<string, unknown>) => string): CrmMessages {
  const s = (key: keyof CrmMessagesKeys) => t(`consulting.schema.${key}`)
  return {
    clientRequired: s("clientRequired"),
    clientName: s("clientName"),
    invalidEmail: s("invalidEmail"),
    titleRequired: s("titleRequired"),
    nameRequired: s("nameRequired"),
    rateMustBePositive: s("rateMustBePositive"),
    mustBePositive: s("mustBePositive"),
    yearMonth: s("yearMonth"),
    pickMonth: s("pickMonth"),
    invalidDate: s("invalidDate"),
    invalidTime: s("invalidTime"),
    endBeforeStartMonth: s("endBeforeStartMonth"),
    amendmentChanges: s("amendmentChanges"),
    writeWhat: s("writeWhat"),
    atMostChars: (n) => t("consulting.schema.atMostChars", { n }),
    nameStep: s("nameStep"),
    endBeforeStart: s("endBeforeStart"),
    oneNow: s("oneNow"),
    atMostSteps: (n) => t("consulting.schema.atMostSteps", { n }),
    nameEntity: s("nameEntity"),
    nameRelation: s("nameRelation"),
    atMostTechnologies: (n) => t("consulting.schema.atMostTechnologies", { n }),
    listOnce: s("listOnce"),
    atMostEntities: (n) => t("consulting.schema.atMostEntities", { n }),
    atMostRelations: (n) => t("consulting.schema.atMostRelations", { n }),
    listedTwice: (name) => t("consulting.schema.listedTwice", { name }),
    noEntity: (name) => t("consulting.schema.noEntity", { name }),
    nameTooLong: s("nameTooLong"),
    notesTooLong: s("notesTooLong"),
    feeMore: s("feeMore"),
    feeLarge: s("feeLarge"),
    changeAfterFee: s("changeAfterFee"),
    changeAfterEnd: s("changeAfterEnd"),
    changesSameMonth: s("changesSameMonth"),
    pickCollaborator: s("pickCollaborator"),
    pickContract: s("pickContract"),
    rateMore: s("rateMore"),
    rateLarge: s("rateLarge"),
    tooManyMonths: s("tooManyMonths"),
    daysNegative: s("daysNegative"),
    atMostDays: s("atMostDays"),
    atMostDecisions: (n) => t("consulting.schema.atMostDecisions", { n }),
    atMostLinks: (n) => t("consulting.schema.atMostLinks", { n }),
    decisionOneLine: s("decisionOneLine"),
    entryNeedsHome: s("entryNeedsHome"),
    onlyDecisionsReplace: s("onlyDecisionsReplace"),
  }
}

/** The keys that are plain strings: the parameterised ones are written out above. */
type CrmMessagesKeys = { [K in keyof CrmMessages as CrmMessages[K] extends string ? K : never]: string }

/** For a form's schema: `useMemo(() => clientSchemas(messages).create, [messages])`. */
export function useCrmMessages(): CrmMessages {
  const t = useTranslations()
  return useMemo(() => crmMessages(t as unknown as Parameters<typeof crmMessages>[0]), [t])
}
