"use client"

import { Button } from "@alter-ego/ui/ui/button"
import {
  Form,
  FormField,
  FormItem,
  FormLabel,
  FormControl,
  FormMessage,
} from "@alter-ego/ui/ui/form"
import { Input } from "@alter-ego/ui/ui/input"
import { zodResolver } from "@hookform/resolvers/zod"
import { useRouter, useSearchParams } from "next/navigation"
import { useTranslations } from "next-intl"
import { useMemo, useState } from "react"
import { useForm } from "react-hook-form"

import { AuthAlert, AuthCard } from "@/components/auth/auth-shell"
import { useAuth } from "@/hooks/use-auth"
import { safeNextPath } from "@/lib/safe-next-path"
import { signInSchema, type SignInFormValues } from "@/types/schemas"

/**
 * Why a sign-in failed. Firebase's own text ("Firebase: Error (auth/invalid-credential).") is not for a person, so
 * the codes a person can act on are worded in the catalog; any other error keeps its message.
 */
function signInFailure(err: unknown, t: (key: `auth.signIn.${"invalidCredentials" | "tooManyRequests" | "network" | "failed"}`) => string): string {
  const code = typeof err === "object" && err !== null && "code" in err ? String((err as { code: unknown }).code) : ""
  if (["auth/invalid-credential", "auth/wrong-password", "auth/user-not-found", "auth/invalid-email"].includes(code)) return t("auth.signIn.invalidCredentials")
  if (code === "auth/too-many-requests") return t("auth.signIn.tooManyRequests")
  if (code === "auth/network-request-failed") return t("auth.signIn.network")
  return err instanceof Error ? err.message : t("auth.signIn.failed")
}

export function LoginForm() {
  const router = useRouter()
  const searchParams = useSearchParams()
  const { signIn } = useAuth()
  const [error, setError] = useState<string | null>(null)
  const [isPending, setIsPending] = useState(false)

  const t = useTranslations()
  const schema = useMemo(() => signInSchema({ email: t("auth.validEmail"), password: t("auth.passwordMin") }), [t])

  const form = useForm<SignInFormValues>({
    resolver: zodResolver(schema),
    defaultValues: {
      email: "",
      password: "",
    },
  })

  async function onSubmit(values: SignInFormValues) {
    setError(null)
    setIsPending(true)
    try {
      await signIn(values.email, values.password)
      // Return to whatever sent us here — the OAuth consent screen, usually.
      router.push(safeNextPath(searchParams.get("next")))
    } catch (err) {
      setError(signInFailure(err, t))
    } finally {
      setIsPending(false)
    }
  }

  return (
    <AuthCard
      title={t("auth.signIn.title")}
      subtitle={t("auth.signIn.subtitle")}
    >
      <Form {...form}>
        <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-4">
          {error && <AuthAlert>{error}</AuthAlert>}
          <FormField
            control={form.control}
            name="email"
            render={({ field }) => (
              <FormItem>
                <FormLabel>{t("auth.email")}</FormLabel>
                <FormControl>
                  <Input
                    className="h-11"
                    type="email"
                    autoComplete="email"
                    placeholder={t("auth.emailPlaceholder")}
                    {...field}
                  />
                </FormControl>
                <FormMessage />
              </FormItem>
            )}
          />
          <FormField
            control={form.control}
            name="password"
            render={({ field }) => (
              <FormItem>
                <FormLabel>{t("auth.password")}</FormLabel>
                <FormControl>
                  <Input className="h-11" type="password" autoComplete="current-password" {...field} />
                </FormControl>
                <FormMessage />
              </FormItem>
            )}
          />
          <Button type="submit" size="lg" className="w-full" disabled={isPending}>
            {isPending ? t("auth.signIn.submitting") : t("auth.signIn.submit")}
          </Button>
        </form>
      </Form>
    </AuthCard>
  )
}
