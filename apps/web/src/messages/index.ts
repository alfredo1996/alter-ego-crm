import financeEn from "@alter-ego/finance/messages/en.json"
import financeIt from "@alter-ego/finance/messages/it.json"

import en from "./en.json"
import it from "./it.json"

/**
 * What the app hands next-intl, per language: its own catalog plus each plugin package's, merged. A package
 * owns its catalogs (`<package>/src/messages/{en,it}.json`, one top-level namespace named for it); a plugin
 * that translates its pages adds its two imports here, and nowhere else.
 */
export const catalogs = {
  en: { ...en, ...financeEn },
  it: { ...it, ...financeIt },
}

/** The package catalogs, for the parity and unused-key checks. */
export const packageCatalogs = {
  finance: { en: financeEn, it: financeIt, source: "packages/modules/finance/src" },
}
