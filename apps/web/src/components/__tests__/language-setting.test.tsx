import { fireEvent, render, screen } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { SettingsShell } from "@/components/settings/settings-shell"
import { useSettingsStore } from "@/stores/settings-store"

import { LocaleProvider } from "../locale-provider"

vi.mock("@/hooks/use-auth", () => ({
  useAuth: () => ({ user: { id: "u1", email: "a@example.com", displayName: "Dana" }, loading: false, refreshUser: vi.fn() }),
}))
vi.mock("@/components/settings/api-keys-section", () => ({ ApiKeysSection: () => null }))
vi.mock("@/components/settings/connectors-section", () => ({ ConnectorsSection: () => null }))
vi.mock("@alter-ego/finance/settings", () => ({ FinancePreferenceRows: () => null, FinanceSettings: () => null }))

function page(initial: "en" | "it" = "en") {
  return (
    <LocaleProvider initialLanguage={initial}>
      <SettingsShell />
    </LocaleProvider>
  )
}

function browserLanguage(language: string) {
  vi.spyOn(window.navigator, "language", "get").mockReturnValue(language)
}

beforeEach(() => {
  useSettingsStore.setState({ language: "browser" })
  browserLanguage("en-US")
})
afterEach(() => {
  vi.restoreAllMocks()
  document.cookie = "ae-lang=; max-age=0; path=/"
})

describe("the Language setting", () => {
  it("offers Browser, English and Italiano, Browser pressed by default", () => {
    render(page())
    const group = screen.getByRole("group", { name: "Language" })
    expect(Array.from(group.querySelectorAll("button")).map((b) => [b.textContent, b.getAttribute("aria-pressed")])).toEqual([
      ["Browser", "true"],
      ["English", "false"],
      ["Italiano", "false"],
    ])
  })

  it("turns the page Italian at once, without a reload, and keeps the names of the languages", () => {
    render(page())
    fireEvent.click(screen.getByRole("button", { name: "Italiano" }))
    expect(screen.getByRole("heading", { level: 1, name: "Impostazioni" })).toBeInTheDocument()
    expect(screen.getByRole("group", { name: "Lingua" })).toBeInTheDocument()
    expect(screen.getByRole("button", { name: "English" })).toBeInTheDocument()
    expect(document.documentElement.lang).toBe("it")
    fireEvent.click(screen.getByRole("button", { name: "English" }))
    expect(screen.getByRole("heading", { level: 1, name: "Settings" })).toBeInTheDocument()
  })

  it("shows the formats of the language beside the row", () => {
    render(page())
    expect(screen.getByText(/€2,509\.15 · 04\/12\/2026$/)).toBeInTheDocument()
    fireEvent.click(screen.getByRole("button", { name: "Italiano" }))
    expect(screen.getByText(/2\.509,15 € · 04\/12\/2026$/)).toBeInTheDocument()
  })

  it("survives a remount: the stored choice wins over what the server guessed", () => {
    const first = render(page())
    fireEvent.click(screen.getByRole("button", { name: "Italiano" }))
    first.unmount()
    render(page("en"))
    expect(screen.getByRole("heading", { level: 1, name: "Impostazioni" })).toBeInTheDocument()
    expect(screen.getByRole("button", { name: "Italiano" })).toHaveAttribute("aria-pressed", "true")
  })

  it("follows an Italian browser while it is on Browser, and an English one otherwise", () => {
    browserLanguage("it-IT")
    const italian = render(page("it"))
    expect(screen.getByRole("heading", { level: 1, name: "Impostazioni" })).toBeInTheDocument()
    italian.unmount()
    browserLanguage("de-DE")
    render(page("it"))
    expect(screen.getByRole("heading", { level: 1, name: "Settings" })).toBeInTheDocument()
  })

  it("mirrors the language it shows in a cookie, for the next server render", () => {
    render(page())
    fireEvent.click(screen.getByRole("button", { name: "Italiano" }))
    expect(document.cookie).toContain("ae-lang=it")
  })
})
