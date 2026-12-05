"use client"

import Link from "next/link"
import { useTranslations } from "next-intl"

import { AuthCard } from "@/components/auth/auth-shell"

// Alter Ego is single-user (#389): sign-up is closed, and the rules refuse any uid
// but the owner's. The page stays so old links say why instead of 404ing.
export function RegisterForm() {
  const t = useTranslations()
  return (
    <AuthCard
      title={t("auth.register.title")}
      subtitle={t("auth.register.subtitle")}
      footer={
        <>
          {t("auth.register.haveAccount")}{" "}
          <Link href="/login" className="font-medium text-foreground underline underline-offset-4 pointer-coarse:-my-3 pointer-coarse:inline-block pointer-coarse:min-w-11 pointer-coarse:py-3">
            {t("auth.register.signInLink")}
          </Link>
        </>
      }
    >
      {null}
    </AuthCard>
  )
}
