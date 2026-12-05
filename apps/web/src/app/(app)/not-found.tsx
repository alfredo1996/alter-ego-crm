"use client"

import { Button } from "@alter-ego/ui/ui/button"
import Link from "next/link"
import { useTranslations } from "next-intl"

export default function AppNotFound() {
  const t = useTranslations()
  return (
    <div className="flex min-h-[50vh] flex-col items-center justify-center gap-4">
      <h2 className="text-xl font-semibold">{t("errors.notFoundTitle")}</h2>
      <p className="text-muted-foreground text-sm">{t("errors.notFoundBody")}</p>
      <Button asChild variant="outline">
        <Link href="/">{t("errors.goHome")}</Link>
      </Button>
    </div>
  )
}
