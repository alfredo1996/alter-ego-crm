"use client"

import { Button } from "@alter-ego/ui/ui/button"
import { Skeleton } from "@alter-ego/ui/ui/skeleton"
import { useRouter, useSearchParams } from "next/navigation"
import { useTranslations } from "next-intl"
import { useEffect, useState } from "react"

import { AuthAlert, AuthCard } from "@/components/auth/auth-shell"
import { useAuth } from "@/hooks/use-auth"
import { parseScopes, SCOPE_READ, SCOPE_WRITE } from "@/lib/oauth/scopes"
import { isModuleOn, MODULES } from "@/modules"

/** Appends parameters to the client's redirect_uri and leaves the app. */
function redirectBack(base: string, params: Record<string, string>) {
  const url = new URL(base)
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v)
  window.location.href = url.toString()
}

export function AuthorizeConsent() {
  const t = useTranslations()
  const params = useSearchParams()
  const router = useRouter()
  const { user, loading, getIdToken } = useAuth()
  const [error, setError] = useState<string | null>(null)
  const [pending, setPending] = useState(false)
  // The redirect_uri is attacker-supplied: nothing may navigate to it, or show
  // it, until the server says this exact pair is registered. The verdict keeps
  // the pair it was for, so a changed link falls back to "checking".
  const [checked, setChecked] = useState<{ clientId: string; redirectUri: string; name: string | false } | null>(null)

  const clientId = params.get("client_id")
  const redirectUri = params.get("redirect_uri")
  const state = params.get("state")
  const codeChallenge = params.get("code_challenge")
  const codeChallengeMethod = params.get("code_challenge_method")
  const responseType = params.get("response_type")
  // What the server will grant, and what the approval posts.
  const scopes = parseScopes(params.get("scope"))
  // What the client will be able to do, which is wider than `scopes`: the server never checks
  // data:read, so a write-only token reads too. Shown only; never added to the grant.
  const shown = scopes.includes(SCOPE_WRITE) && !scopes.includes(SCOPE_READ) ? [SCOPE_READ, ...scopes] : scopes
  // Built at render: it reads what this build runs, so the screen cannot name data the build lacks.
  // The fallback is only the guard for an empty plugin set, which resolveModules never yields.
  const dataPhrase = MODULES.filter((m) => isModuleOn(m.id))
    .map((m) => t(`consent.data.${m.id}`))
    .join("; ") || t("consent.dataFallback")
  const labels: Record<string, string> = {
    [SCOPE_READ]: t("consent.scopeRead", { data: dataPhrase }),
    [SCOPE_WRITE]: t("consent.scopeWrite", { data: dataPhrase }),
  }

  // The route's metadata title is static English (the route stays static); the tab follows the language.
  const tabTitle = t("consent.title")
  useEffect(() => {
    document.title = tabTitle
  }, [tabTitle])

  useEffect(() => {
    if (loading || user) return
    // Come back here after sign-in rather than dropping the request on the floor.
    const next = `${window.location.pathname}${window.location.search}`
    router.replace(`/login?next=${encodeURIComponent(next)}`)
  }, [loading, user, router])

  useEffect(() => {
    if (!user || !clientId || !redirectUri) return
    let live = true
    const q = new URLSearchParams({ client_id: clientId, redirect_uri: redirectUri })
    fetch(`/api/oauth/client?${q}`)
      .then((r) => r.json() as Promise<{ valid?: boolean; clientName?: string }>)
      .then((d) => live && setChecked({ clientId, redirectUri, name: d.valid ? (d.clientName ?? "") : false }))
      .catch(() => live && setChecked({ clientId, redirectUri, name: false }))
    return () => {
      live = false
    }
  }, [user, clientId, redirectUri])

  if (loading || !user) {
    return <Skeleton className="h-80 w-full rounded-xl" />
  }

  const verdict = checked && checked.clientId === clientId && checked.redirectUri === redirectUri ? checked : null
  const clientName = verdict ? verdict.name : null

  // Validated again server-side; this is only to fail early with a readable message.
  const invalid = !clientId || !redirectUri
    ? t("consent.error.missingParams")
    : responseType !== "code"
      ? t("consent.error.codeFlow")
      : !codeChallenge || codeChallengeMethod !== "S256"
        ? t("consent.error.pkce")
        : scopes.length === 0
          ? t("consent.error.noScopes")
          : clientName === false
          ? t("consent.error.unregistered")
          : null

  async function approve() {
    setError(null)
    setPending(true)
    try {
      const idToken = await getIdToken()
      if (!idToken) throw new Error(t("consent.error.sessionExpired"))

      const res = await fetch("/api/oauth/authorize", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          idToken,
          clientId,
          redirectUri,
          scope: scopes.join(" "),
          codeChallenge,
          codeChallengeMethod,
        }),
      })
      const data = (await res.json()) as { code?: string; error_description?: string }
      if (!res.ok || !data.code) throw new Error(data.error_description ?? t("consent.error.failed"))

      redirectBack(verdict!.redirectUri, { code: data.code, ...(state ? { state } : {}) })
    } catch (err) {
      setError(err instanceof Error ? err.message : t("consent.error.failed"))
      setPending(false)
    }
  }

  function deny() {
    if (!verdict || verdict.name === false) return
    redirectBack(verdict.redirectUri, { error: "access_denied", ...(state ? { state } : {}) })
  }

  return (
    <AuthCard
      title={t("consent.title")}
      subtitle={invalid ? t("consent.cannotComplete") : t("consent.signedInAs", { email: user.email })}
    >
      {invalid ? (
        <AuthAlert>{invalid}</AuthAlert>
      ) : clientName === null ? (
        <Skeleton className="h-48 w-full rounded-xl" />
      ) : (
        <div className="space-y-4">
          <p className="text-sm text-subtle-foreground">
            {t("consent.intro")}
          </p>
          <ul className="space-y-2 text-sm">
            {shown.map((s) => (
              <li key={s} className="flex gap-2">
                <span aria-hidden="true">•</span>
                <span>{labels[s] ?? s}</span>
              </li>
            ))}
          </ul>
          {/* The registered name is client-supplied, so show the redirect host —
              that is the part an attacker cannot fake. */}
          <p className="text-meta text-muted-foreground">
            {t.rich("consent.redirect", {
              host: new URL(verdict!.redirectUri).host,
              strong: (chunks) => <strong className="font-semibold text-foreground">{chunks}</strong>,
            })}
          </p>
          {error && <AuthAlert>{error}</AuthAlert>}
          <div className="flex gap-2 pt-2">
            <Button size="lg" className="flex-1" onClick={approve} disabled={pending}>
              {pending ? t("consent.authorizing") : t("consent.approve")}
            </Button>
            <Button size="lg" variant="outline" className="flex-1" onClick={deny} disabled={pending}>
              {t("consent.deny")}
            </Button>
          </div>
        </div>
      )}
    </AuthCard>
  )
}
