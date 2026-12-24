import { fireEvent, render, screen } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { SettingsShell } from "@/components/settings/settings-shell"
import { useSettingsStore } from "@/stores/settings-store"

import { LocaleProvider } from "../locale-provider"

const { pathname } = vi.hoisted(() => ({ pathname: { current: "/settings" } }))
vi.mock("next/navigation", () => ({ usePathname: () => pathname.current }))
vi.mock("@/hooks/use-auth", () => ({
  useAuth: () => ({ user: { id: "u1", email: "a@example.com", displayName: "Dana" }, loading: false, refreshUser: vi.fn() }),
}))
vi.mock("@/components/settings/api-keys-section", () => ({ ApiKeysSection: () => null }))
vi.mock("@/components/settings/connectors-section", () => ({ ConnectorsSection: () => null }))
vi.mock("@/components/settings/fic-section", () => ({ FicSection: () => null }))
vi.mock("@alter-ego/finance/settings", () => ({ FinancePreferenceRows: () => null, FinanceSettings: () => null }))

function page() {
  return (
    <LocaleProvider>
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
  pathname.current = "/settings"
  document.documentElement.lang = "en"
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

  it("keeps the sample in one piece on a narrow screen", () => {
    render(page())
    expect(screen.getByText(/€2,509\.15 · 04\/12\/2026$/)).toHaveClass("whitespace-nowrap", "tabular-nums")
  })

  it("survives a remount: the stored choice wins over the English the server rendered", () => {
    const first = render(page())
    fireEvent.click(screen.getByRole("button", { name: "Italiano" }))
    first.unmount()
    render(page())
    expect(screen.getByRole("heading", { level: 1, name: "Impostazioni" })).toBeInTheDocument()
    expect(screen.getByRole("button", { name: "Italiano" })).toHaveAttribute("aria-pressed", "true")
  })

  it("follows an Italian browser while it is on Browser, and an English one otherwise", () => {
    browserLanguage("it-IT")
    const italian = render(page())
    expect(screen.getByRole("heading", { level: 1, name: "Impostazioni" })).toBeInTheDocument()
    italian.unmount()
    browserLanguage("de-DE")
    render(page())
    expect(screen.getByRole("heading", { level: 1, name: "Settings" })).toBeInTheDocument()
  })

  it.each(["/en/docs", "/it/docs/guide/settings"])("leaves <html lang> to the docs on %s", (path) => {
    pathname.current = path
    render(page())
    fireEvent.click(screen.getByRole("button", { name: "Italiano" }))
    expect(document.documentElement.lang).toBe("en")
  })
})
