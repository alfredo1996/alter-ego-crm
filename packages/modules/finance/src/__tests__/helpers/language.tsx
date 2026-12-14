import { setAppLanguage, type AppLanguage } from "@alter-ego/kernel/locale"
import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { render } from "@testing-library/react"
import { NextIntlClientProvider } from "next-intl"

import english from "../../messages/en.json"
import italian from "../../messages/it.json"

import type { ReactElement } from "react"

const MESSAGES = { en: english, it: italian }

/** A page in one language: the finance catalog for it, the kernel's formats set to it, a query client with no retries and the app's staleTime. */
export function showIn(lang: AppLanguage, ui: ReactElement) {
  setAppLanguage(lang)
  return render(
    <NextIntlClientProvider locale={lang} messages={MESSAGES[lang]}>
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: 60_000 } } })}>{ui}</QueryClientProvider>
    </NextIntlClientProvider>,
  )
}

/** A text match compares the plain space: Intl writes money with a no-break one. */
export const plain = (text: string | null) => (text ?? "").replace(/[   ]/g, " ")
