import { FiltersSheet } from "@alter-ego/ui/filters-sheet"
import { PageLoader } from "@alter-ego/ui/page/page-state"
import { Dialog, DialogContent, DialogTitle } from "@alter-ego/ui/ui/dialog"
import { fireEvent, render, screen, within } from "@testing-library/react"
import { afterEach, describe, expect, it, vi } from "vitest"

import AppError from "@/app/(app)/error"
import AppNotFound from "@/app/(app)/not-found"
import AuthError from "@/app/(auth)/error"
import RootNotFound from "@/app/not-found"
import { ConfirmDeleteDialog } from "@/components/confirm-delete-dialog"
import { LocaleProvider } from "@/components/locale-provider"
import { useSettingsStore } from "@/stores/settings-store"

vi.mock("next/navigation", () => ({ usePathname: () => "/clients" }))

function inLanguage(language: "en" | "it", node: React.ReactNode) {
  useSettingsStore.setState({ language })
  return <LocaleProvider>{node}</LocaleProvider>
}
afterEach(() => useSettingsStore.setState({ language: "en" }))

const boom = Object.assign(new Error(""), { digest: undefined })

describe.each([
  { language: "it" as const, title: "Qualcosa è andato storto", fallback: "Si è verificato un errore imprevisto.", retry: "Riprova", notFound: "Pagina non trovata", notFoundBody: "La pagina che cerchi non esiste.", home: "Vai alla home" },
  { language: "en" as const, title: "Something went wrong", fallback: "An unexpected error occurred.", retry: "Try Again", notFound: "Page not found", notFoundBody: "The page you're looking for doesn't exist.", home: "Go home" },
])("the error and not-found pages under $language", (t) => {
  it.each([
    ["the app's error page", AppError],
    ["the sign-in error page", AuthError],
  ])("%s says what happened and offers the retry", (_n, Page) => {
    const reset = vi.fn()
    render(inLanguage(t.language, <Page error={boom} reset={reset} />))
    expect(screen.getByRole("heading", { name: t.title })).toBeInTheDocument()
    expect(screen.getByText(t.fallback)).toBeInTheDocument()
    fireEvent.click(screen.getByRole("button", { name: t.retry }))
    expect(reset).toHaveBeenCalledTimes(1)
  })

  it("an error keeps its own message, which is data", () => {
    render(inLanguage(t.language, <AppError error={new Error("Missing or insufficient permissions.")} reset={() => {}} />))
    expect(screen.getByText("Missing or insufficient permissions.")).toBeInTheDocument()
    expect(screen.queryByText(t.fallback)).toBeNull()
  })

  it.each([
    ["the app's", AppNotFound],
    ["the site's, for an address no route has", RootNotFound],
  ])("%s not-found page says so and leads home", (_n, Page) => {
    render(inLanguage(t.language, <Page />))
    expect(screen.getByRole("heading", { name: t.notFound })).toBeInTheDocument()
    expect(screen.getByText(t.notFoundBody)).toBeInTheDocument()
    expect(screen.getByRole("link", { name: t.home })).toHaveAttribute("href", "/")
  })
})

describe.each([
  { language: "it" as const, del: "Elimina", deleting: "Eliminazione...", cancel: "Annulla", close: "Chiudi" },
  { language: "en" as const, del: "Delete", deleting: "Deleting...", cancel: "Cancel", close: "Close" },
])("the shared confirm dialog under $language", (t) => {
  const dialog = (isPending: boolean) => (
    <ConfirmDeleteDialog open onOpenChange={() => {}} title="x" description="y" onConfirm={() => {}} isPending={isPending} />
  )

  it("reads its own buttons in the language", () => {
    render(inLanguage(t.language, dialog(false)))
    const d = screen.getByRole("alertdialog")
    expect(within(d).getByRole("button", { name: t.del })).toBeInTheDocument()
    expect(within(d).getByRole("button", { name: t.cancel })).toBeInTheDocument()
  })

  it("says it is working while it deletes", () => {
    render(inLanguage(t.language, dialog(true)))
    expect(screen.getByRole("button", { name: t.deleting })).toBeDisabled()
  })

  it("lets the caller's own words win", () => {
    render(
      inLanguage(
        t.language,
        <ConfirmDeleteDialog open onOpenChange={() => {}} title="x" description="y" onConfirm={() => {}} isPending={false} confirmLabel="Remove" cancelLabel="Keep" />,
      ),
    )
    expect(screen.getByRole("button", { name: "Remove" })).toBeInTheDocument()
    expect(screen.getByRole("button", { name: "Keep" })).toBeInTheDocument()
  })
})

// A page nobody translated yet still hands the kit its words, so those read in the app's language.
describe("the kit on a page that is not translated", () => {
  const page = (
    <>
      <PageLoader />
      <FiltersSheet active={2}>
        <p>untranslated filter</p>
      </FiltersSheet>
    </>
  )

  it("reads Italian under Italiano", () => {
    render(inLanguage("it", page))
    expect(screen.getByRole("status", { name: "Caricamento" })).toBeInTheDocument()
    fireEvent.click(screen.getByRole("button", { name: "Filtri (2)" }))
    const sheet = screen.getByRole("dialog", { name: "Filtri" })
    expect(within(sheet).getByRole("button", { name: "Fatto" })).toBeInTheDocument()
    expect(within(sheet).getByRole("button", { name: "Chiudi" })).toBeInTheDocument()
    expect(within(sheet).getByText("untranslated filter")).toBeInTheDocument()
  })

  it("reads English under English", () => {
    render(inLanguage("en", page))
    expect(screen.getByRole("status", { name: "Loading" })).toBeInTheDocument()
    fireEvent.click(screen.getByRole("button", { name: "Filters (2)" }))
    expect(within(screen.getByRole("dialog", { name: "Filters" })).getByRole("button", { name: "Done" })).toBeInTheDocument()
  })

  it("names a dialog's close button in the language", () => {
    render(
      inLanguage(
        "it",
        <Dialog open>
          <DialogContent>
            <DialogTitle>t</DialogTitle>
          </DialogContent>
        </Dialog>,
      ),
    )
    expect(within(screen.getByRole("dialog")).getByRole("button", { name: "Chiudi" })).toBeInTheDocument()
  })

  it("follows a switch of language without a reload", () => {
    const { rerender } = render(inLanguage("it", <PageLoader />))
    expect(screen.getByRole("status", { name: "Caricamento" })).toBeInTheDocument()
    rerender(inLanguage("en", <PageLoader />))
    expect(screen.getByRole("status", { name: "Loading" })).toBeInTheDocument()
  })
})
