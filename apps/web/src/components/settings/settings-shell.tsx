"use client"

import { FinancePreferenceRows, FinanceSettings } from "@alter-ego/finance/settings"
import { eurShort } from "@alter-ego/kernel/currency"
import { formatNumericDate } from "@alter-ego/kernel/dates"
import { OnThisPage } from "@alter-ego/ui/page/on-this-page"
import { PageHeader } from "@alter-ego/ui/page/page-header"
import { SegmentedButtons } from "@alter-ego/ui/page/segmented-buttons"
import { Button } from "@alter-ego/ui/ui/button"
import { Input } from "@alter-ego/ui/ui/input"
import { Label } from "@alter-ego/ui/ui/label"
import { Skeleton } from "@alter-ego/ui/ui/skeleton"
import { useToast } from "@alter-ego/ui/use-toast"
import { Sun, Moon, Monitor, Pencil, Globe } from "lucide-react"
import { useTranslations } from "next-intl"
import { useState } from "react"

import { ApiKeysSection } from "@/components/settings/api-keys-section"
import { ConnectorsSection } from "@/components/settings/connectors-section"
import { FicSection } from "@/components/settings/fic-section"
import { ModulesSection } from "@/components/settings/modules-section"
import { SettingsRow, SettingsSection } from "@/components/settings/settings-section"
import { useAuth } from "@/hooks/use-auth"
import { getBackend } from "@/lib/backend"
import { isModuleOn } from "@/modules"
import { useSettingsStore } from "@/stores/settings-store"

const themeOptions = [
  { value: "light" as const, label: "settings.preferences.light", icon: Sun },
  { value: "dark" as const, label: "settings.preferences.dark", icon: Moon },
  { value: "system" as const, label: "settings.preferences.system", icon: Monitor },
] as const

// The names of the languages are the same in every language.
const languageOptions = [
  { value: "browser" as const, label: "settings.preferences.browser", icon: Globe },
  { value: "en" as const, label: "settings.preferences.english", icon: undefined },
  { value: "it" as const, label: "settings.preferences.italian", icon: undefined },
] as const

export function SettingsShell() {
  const { user, loading: authLoading, refreshUser } = useAuth()
  const { theme, setTheme, language, setLanguage } = useSettingsStore()
  const t = useTranslations()
  const { toast } = useToast()

  const [editingProfile, setEditingProfile] = useState(false)
  const [profileDisplayName, setProfileDisplayName] = useState("")
  const [profileEmail, setProfileEmail] = useState("")
  const [savingProfile, setSavingProfile] = useState(false)

  function startEditProfile() {
    setProfileDisplayName(user?.displayName ?? "")
    setProfileEmail(user?.email ?? "")
    setEditingProfile(true)
  }

  async function saveProfile() {
    setSavingProfile(true)
    try {
      await getBackend().auth.updateProfile({
        // A user with no name yet may change the email alone: a blank one is never sent.
        ...(profileDisplayName.trim() && { displayName: profileDisplayName.trim() }),
        email: profileEmail || undefined,
      })
      await refreshUser()
      toast({ title: t("settings.profile.updated") })
      setEditingProfile(false)
    } catch (err) {
      toast({
        title: t("settings.profile.updateFailed"),
        description: err instanceof Error ? err.message : t("settings.unknownError"),
        variant: "destructive",
      })
    } finally {
      setSavingProfile(false)
    }
  }

  if (authLoading) {
    return (
      <div>
        <Skeleton className="mb-6 h-8 w-32" />
        <div className="space-y-6">
          <Skeleton className="h-48 rounded-xl" />
          <Skeleton className="h-36 rounded-xl" />
          <Skeleton className="h-36 rounded-xl" />
        </div>
      </div>
    )
  }

  // Personal Finance brings its own sections (Categories & Tags, Data, Danger Zone) when it is on; the app's
  // rows go into its Data section as children, so there is one Data section either way.
  const finance = isModuleOn("finance")
  const sections = [
    { id: "profile", label: t("settings.profile.title") },
    { id: "preferences", label: t("settings.preferences.title") },
    { id: "modules", label: t("settings.plugins.title") },
    ...(finance ? [{ id: "sorting", label: t("finance.settings.sorting.title") }] : []),
    { id: "data", label: t("settings.data.title") },
    ...(finance ? [{ id: "danger", label: t("finance.settings.danger.title") }] : []),
  ]
  const dataRows = (
    <>
      <ApiKeysSection userId={user?.id} />
      <ConnectorsSection />
      {isModuleOn("accounting") && <FicSection />}
    </>
  )

  return (
    <div>
      <PageHeader className="mb-6" title={t("settings.title")} subtitle={t("settings.subtitle")} />

      <div className="flex flex-col gap-6 lg:flex-row lg:gap-12">
        <OnThisPage items={sections} aria-label={t("settings.onThisPage")} title={t("settings.onThisPage")} />

        <div className="flex min-w-0 max-w-[720px] flex-1 flex-col gap-11">
          <SettingsSection
            id="profile"
            title={t("settings.profile.title")}
            description={t("settings.profile.description")}
            actions={
              !editingProfile && (
                <Button variant="outline" size="lg" onClick={startEditProfile}>
                  <Pencil />
                  {t("settings.profile.edit")}
                </Button>
              )
            }
          >
            {editingProfile ? (
              <SettingsRow label={t("settings.profile.yourDetails")} stacked>
                <div className="space-y-4">
                  <div className="space-y-1.5">
                    <Label htmlFor="profile-name">{t("settings.profile.displayName")}</Label>
                    <Input
                      id="profile-name"
                      value={profileDisplayName}
                      onChange={(e) => setProfileDisplayName(e.target.value)}
                      placeholder={t("settings.profile.namePlaceholder")}
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="profile-email">{t("settings.profile.email")}</Label>
                    <Input
                      id="profile-email"
                      type="email"
                      value={profileEmail}
                      onChange={(e) => setProfileEmail(e.target.value)}
                      placeholder={t("settings.profile.emailPlaceholder")}
                    />
                  </div>
                  <div className="flex gap-2">
                    <Button onClick={saveProfile} disabled={savingProfile || (!!user?.displayName && !profileDisplayName.trim())}>
                      {savingProfile ? t("settings.profile.saving") : t("settings.profile.save")}
                    </Button>
                    <Button variant="outline" onClick={() => setEditingProfile(false)}>
                      {t("settings.cancel")}
                    </Button>
                  </div>
                </div>
              </SettingsRow>
            ) : (
              <>
                <SettingsRow label={t("settings.profile.displayName")}>
                  <span className="text-[15px] text-foreground">{user?.displayName ?? t("settings.profile.notSet")}</span>
                </SettingsRow>
                <SettingsRow label={t("settings.profile.email")} hint={t("settings.profile.emailHint")}>
                  <span className="min-w-0 break-all text-[15px] text-foreground">{user?.email ?? t("settings.profile.notSignedIn")}</span>
                </SettingsRow>
              </>
            )}
          </SettingsSection>

          <SettingsSection id="preferences" title={t("settings.preferences.title")} description={t("settings.preferences.description")}>
            <SettingsRow label={t("settings.preferences.theme")} labelId="theme-label" hint={t("settings.preferences.themeHint")}>
              <SegmentedButtons
                aria-labelledby="theme-label"
                value={theme}
                onChange={setTheme}
                options={themeOptions.map(({ value, label, icon: Icon }) => ({ value, label: t(label), icon: <Icon aria-hidden className="size-[15px]" /> }))}
              />
            </SettingsRow>
            <SettingsRow
              label={t("settings.preferences.language")}
              labelId="language-label"
              hint={
                <>
                  {t("settings.preferences.languageHint")}{" "}
                  <span className="whitespace-nowrap tabular-nums text-foreground">{`${eurShort(2509.15)} · ${formatNumericDate(new Date(2026, 11, 4))}`}</span>
                </>
              }
            >
              <SegmentedButtons
                aria-labelledby="language-label"
                value={language}
                onChange={(next) => {
                  setLanguage(next)
                  // The switch remounts the page, which drops focus; put it back on the pressed option.
                  setTimeout(() => document.querySelector<HTMLElement>('[aria-labelledby="language-label"] [aria-pressed="true"]')?.focus())
                }}
                options={languageOptions.map(({ value, label, icon: Icon }) => ({ value, label: t(label), icon: Icon && <Icon aria-hidden className="size-[15px]" /> }))}
              />
            </SettingsRow>
            {finance && <FinancePreferenceRows />}
          </SettingsSection>

          <ModulesSection />

          {finance ? (
            <FinanceSettings>{dataRows}</FinanceSettings>
          ) : (
            <SettingsSection id="data" title={t("settings.data.title")} description={t("settings.data.description")}>
              {dataRows}
            </SettingsSection>
          )}

        </div>
      </div>
    </div>
  )
}
