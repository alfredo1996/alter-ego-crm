import { StatusPill, TagChip } from "@alter-ego/ui/page/status-pill"
import { useTranslations } from "next-intl"

import { SettingsRow, SettingsSection } from "@/components/settings/settings-section"
import { isModuleOn, selection as deploymentSelection, MODULES, type ModuleId } from "@/modules"

interface ModulesSectionProps {
  /** Defaults to this deployment's registry; a test passes its own. */
  isOn?: (id: ModuleId) => boolean
  selection?: { variable: string; value: string }
}

/** Read-only: the deployment chooses its plugins, not the user (NEXT_PUBLIC_PLUGINS). */
export function ModulesSection({ isOn = isModuleOn, selection = deploymentSelection }: ModulesSectionProps) {
  const t = useTranslations()
  return (
    <SettingsSection id="modules" title={t("settings.plugins.title")} description={t("settings.plugins.description")}>
      {MODULES.map((m) => (
        <SettingsRow
          key={m.id}
          label={
            <span className="inline-flex flex-wrap items-center gap-2">
              {t(`modules.${m.id}.label`)}
              {m.requires.map((id) => (
                <TagChip key={id} mono={false}>
                  {t("settings.plugins.needs", { name: t(`modules.${id}.label`) })}
                </TagChip>
              ))}
            </span>
          }
          hint={t(`modules.${m.id}.summary`)}
        >
          <StatusPill tone={isOn(m.id) ? "success" : "neutral"}>{isOn(m.id) ? t("settings.plugins.on") : t("settings.plugins.off")}</StatusPill>
        </SettingsRow>
      ))}
      <SettingsRow
        label={t("settings.plugins.listed")}
        hint={t.rich("settings.plugins.listedHint", { variable: selection.variable, chip: (chunks) => <TagChip>{chunks}</TagChip> })}
      >
        <TagChip>{selection.value}</TagChip>
      </SettingsRow>
    </SettingsSection>
  )
}
