"use client"

import { zodResolver } from "@hookform/resolvers/zod"
import { useTranslations } from "next-intl"
import { useCallback } from "react"

import type { FieldErrors, FieldValues, Resolver } from "react-hook-form"
import type { z } from "zod"

/**
 * The finance forms' resolver: the schemas (shared with the adapters and the MCP tools, so English) decide what is
 * wrong, and the message a form shows is the catalog's, in the language in use.
 */
// ponytail: a closed table from the schemas' English sentence to the catalog's, one entry per message a form
// schema can raise (the language tests submit each form and check the ones a person can reach: the splits live outside
// react-hook-form, and a text box stops at its schema's length, so neither raises a message here). A message not in it stays as the schema
// wrote it; the upgrade path is schema factories that take the words, as Consulting's do.
export function useFormResolver<I extends FieldValues, O>(schema: z.ZodType<O, I>): Resolver<I, unknown, O> {
  const t = useTranslations("finance.formErrors")
  const words: Record<string, string> = {
    "Account name is required": t("accountName"),
    "Account type is required": t("accountType"),
    "Account is required": t("accountRequired"),
    "Amount must be positive": t("amountPositive"),
    "Description is required": t("descriptionRequired"),
    "Select the destination account": t("destinationRequired"),
    "Source and destination must differ": t("destinationDiffers"),
    "Budget name is required": t("budgetName"),
    "Category name is required": t("categoryName"),
    "Goal name is required": t("goalName"),
    "Target must be positive": t("goalTarget"),
  }
  const base = zodResolver(schema) as Resolver<I, unknown, O>
  const translate = (errors: FieldErrors<I>): FieldErrors<I> =>
    Object.fromEntries(
      Object.entries(errors).map(([field, error]) => {
        const e = error as { message?: string }
        return [field, { ...e, ...(e.message && words[e.message] ? { message: words[e.message] } : {}) }]
      }),
    ) as FieldErrors<I>
   
  return useCallback<Resolver<I, unknown, O>>(async (values, context, options) => {
    const result = await base(values, context, options)
    return (Object.keys(result.errors).length > 0 ? { ...result, errors: translate(result.errors) } : result) as Awaited<ReturnType<Resolver<I, unknown, O>>>
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the words change only with the language, which remounts the page
  }, [schema])
}
