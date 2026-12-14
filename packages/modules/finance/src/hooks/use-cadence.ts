"use client"

import { useTranslations } from "next-intl"

import type { RecurringFrequency, RecurringTransaction } from "../types"

/** How often a rule repeats, in the language in use: "Monthly", or "Every 2 weeks". */
export function useCadence() {
  const t = useTranslations("finance")
  const name = (frequency: RecurringFrequency) =>
    frequency === "daily"
      ? t("recurring.cadence.daily")
      : frequency === "weekly"
        ? t("recurring.cadence.weekly")
        : frequency === "monthly"
          ? t("recurring.cadence.monthly")
          : t("recurring.cadence.yearly")
  const label = ({ frequency, interval }: Pick<RecurringTransaction, "frequency" | "interval">) =>
    interval === 1
      ? name(frequency)
      : frequency === "daily"
        ? t("recurring.every.daily", { interval })
        : frequency === "weekly"
          ? t("recurring.every.weekly", { interval })
          : frequency === "monthly"
            ? t("recurring.every.monthly", { interval })
            : t("recurring.every.yearly", { interval })
  return { name, label }
}
