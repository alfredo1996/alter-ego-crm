/** The browser tab's title follows the language and the route: set by the LocaleProvider, not by each page. */
import { useRecordTitle } from "@alter-ego/ui/record-title"
import { act, render } from "@testing-library/react"
import { afterEach, describe, expect, it, vi } from "vitest"

import { LocaleProvider } from "@/components/locale-provider"
import { useSettingsStore } from "@/stores/settings-store"

let pathname = "/invoices"
vi.mock("next/navigation", () => ({ usePathname: () => pathname }))

afterEach(() => {
  pathname = "/invoices"
  useSettingsStore.setState({ language: "en" })
  document.title = ""
})

function show(path: string, language: "en" | "it") {
  pathname = path
  useSettingsStore.setState({ language })
  return render(<LocaleProvider>{null}</LocaleProvider>)
}

describe("tab title", () => {
  it.each([
    ["/invoices", "Invoices", "Fatture"],
    ["/cash-book", "Cash Book", "Prima nota"],
    ["/settings", "Settings", "Impostazioni"],
    ["/clients/c1", "Client", "Cliente"],
    ["/contracts/e1", "Contract", "Contratto"],
    ["/solutions/s1", "Solution", "Soluzione"],
    ["/accounts/a1", "Account", "Conto"],
    ["/invoices/i1/file", "Invoice File", "File della fattura"],
    ["/oauth/authorize", "Authorize Connector", "Autorizza il connettore"],
    ["/login", "Alter Ego", "Alter Ego"],
  ])("%s reads the catalog", (path, en, it) => {
    const view = show(path, "en")
    expect(document.title).toBe(en)
    view.unmount()
    show(path, "it")
    expect(document.title).toBe(it)
  })

  it("a language switch and a navigation both change it", () => {
    const view = show("/invoices", "en")
    expect(document.title).toBe("Invoices")
    act(() => useSettingsStore.setState({ language: "it" }))
    expect(document.title).toBe("Fatture")
    pathname = "/clients"
    view.rerender(<LocaleProvider>{null}</LocaleProvider>)
    expect(document.title).toBe("Clienti")
  })

  it("puts its title back when Next's streamed metadata title replaces it", async () => {
    show("/invoices", "it")
    document.title = "Invoices"
    await vi.waitFor(() => expect(document.title).toBe("Fatture"))
    const late = document.createElement("title")
    late.textContent = "Clients"
    document.head.prepend(late)
    await vi.waitFor(() => expect(document.title).toBe("Fatture"))
    late.remove()
  })

  it.each(["/invoices/xyz", "/settings/foo"])("%s, no route of the app, reads the brand", (path) => {
    show(path, "it")
    expect(document.title).toBe("Alter Ego")
  })

  it.each([
    ["/clients/c1", "Client"],
    ["/solutions/s1", "Solution"],
    ["/accounts/a1", "Account"],
    ["/contracts/e1", "Contract"],
  ])("%s reads the record's name once it is loaded, and %s again after leaving", (path, word) => {
    function Page({ name }: { name?: string }) {
      useRecordTitle(name)
      return null
    }
    pathname = path
    const view = render(<LocaleProvider><Page /></LocaleProvider>)
    expect(document.title).toBe(word)
    view.rerender(<LocaleProvider><Page name="Nordwind" /></LocaleProvider>)
    expect(document.title).toBe("Nordwind")
    view.rerender(<LocaleProvider>{null}</LocaleProvider>)
    expect(document.title).toBe(word)
  })

  // The title's getter collapses spaces: a name written as stored would never equal it, and the observer would loop.
  it("writes a record's name with its spaces collapsed", () => {
    function Page() {
      useRecordTitle(" Nordwind \n Retail ")
      return null
    }
    pathname = "/clients/c1"
    render(<LocaleProvider><Page /></LocaleProvider>)
    expect(document.title).toBe("Nordwind Retail")
  })

  it("leaves the docs to their own title", () => {
    document.title = "Docs page"
    show("/en/docs/start", "it")
    expect(document.title).toBe("Docs page")
  })
})
