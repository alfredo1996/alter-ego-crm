"use client"

import { Button } from "@alter-ego/ui/ui/button"
import { useTranslations } from "next-intl"

export default function AppError({
  error,
  reset,
}: {
  error: Error & { digest?: string }
  reset: () => void
}) {
  const t = useTranslations()
  return (
    <div className="flex min-h-[50vh] flex-col items-center justify-center gap-4">
      <h2 className="text-xl font-semibold">{t("errors.title")}</h2>
      <p className="text-muted-foreground text-sm">
        {error.message || t("errors.unexpected")}
      </p>
      <Button onClick={reset} variant="outline">
        {t("kit.tryAgain")}
      </Button>
    </div>
  )
}
