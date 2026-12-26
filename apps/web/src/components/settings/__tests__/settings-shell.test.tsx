import { fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import { beforeEach, describe, expect, it, vi } from "vitest"

import { useSettingsStore } from "@/stores/settings-store"

import { SettingsShell } from "../settings-shell"

import type * as Modules from "@/modules"

const updateProfile = vi.hoisted(() => vi.fn().mockResolvedValue(undefined))
vi.mock("@/lib/backend", () => ({ getBackend: () => ({ auth: { updateProfile } }) }))
const profile = vi.hoisted(() => ({ name: "Dana" as string | null }))
vi.mock("@/hooks/use-auth", () => ({
  useAuth: () => ({ user: { id: "u1", email: "a@example.com", displayName: profile.name }, loading: false, refreshUser: vi.fn() }),
}))
vi.mock("@alter-ego/ui/use-toast", () => ({ useToast: () => ({ toast: vi.fn() }) }))
vi.mock("@/components/settings/api-keys-section", () => ({ ApiKeysSection: () => null }))
vi.mock("@/components/settings/connectors-section", () => ({ ConnectorsSection: () => null }))
vi.mock("@/components/settings/fic-section", () => ({ FicSection: () => <div>Fatture in Cloud row</div> }))

// Whether Personal Finance is listed is the one thing each case sets; every other plugin follows the default.
const finance = vi.hoisted(() => ({ on: false }))
const accounting = vi.hoisted(() => ({ on: true }))
vi.mock("@/modules", async (orig) => {
  const mod = await orig<typeof Modules>()
  return { ...mod, isModuleOn: (id: Parameters<typeof mod.isModuleOn>[0]) => (id === "finance" ? finance.on : id === "accounting" ? accounting.on : mod.isModuleOn(id)) }
})
// The package's own sections need its host, a query client and a backend; their own tests cover them.
vi.mock("@alter-ego/finance/settings", () => ({
  FinancePreferenceRows: () => <div>Finance preference rows</div>,
  FinanceSettings: ({ children }: { children?: React.ReactNode }) => (
    <>
      <section aria-labelledby="sorting-h">
        <h2 id="sorting-h">Categories &amp; Tags</h2>
      </section>
      <section aria-labelledby="data-h">
        <h2 id="data-h">Data</h2>
        {children}
      </section>
      <section aria-labelledby="danger-h">
        <h2 id="danger-h">Danger Zone</h2>
      </section>
    </>
  ),
}))

describe("SettingsShell", () => {
  beforeEach(() => {
    useSettingsStore.setState({ theme: "system" })
    finance.on = false
    accounting.on = true
  })

  it.each([true, false])("shows the Fatture in Cloud row only with Accounting on (%s)", (on) => {
    accounting.on = on
    render(<SettingsShell />)
    expect(screen.queryByText("Fatture in Cloud row") !== null).toBe(on)
  })

  it("offers the theme alone under Preferences: nothing reads a currency, a locale or an AI mode", () => {
    render(<SettingsShell />)
    expect(screen.getByRole("group", { name: "Theme" })).toBeInTheDocument()
    for (const name of ["Currency", "AI Features"]) expect(screen.queryByRole("group", { name })).toBeNull()
    expect(screen.queryByText("Language and Format")).toBeNull()
  })

  it("gives every section its own heading and an index link to it, Plugins after Preferences", () => {
    render(<SettingsShell />)
    const index = screen.getByRole("navigation", { name: "On this page" })
    const names = ["Profile", "Preferences", "Plugins", "Data"]
    expect(screen.getAllByRole("heading", { level: 2 }).map((h) => h.textContent)).toEqual(names)
    for (const name of names) {
      expect(within(index).getByRole("link", { name })).toBeInTheDocument()
    }
    expect(within(index).getByRole("link", { name: "Plugins" })).toHaveAttribute("href", "#modules")
  })

  it("saves a display name trimmed, and never a blank one", async () => {
    render(<SettingsShell />)
    fireEvent.click(screen.getByRole("button", { name: "Edit" }))
    const name = screen.getByLabelText("Display Name")
    for (const blank of ["", "   "]) {
      fireEvent.change(name, { target: { value: blank } })
      expect(screen.getByRole("button", { name: "Save Changes" })).toBeDisabled()
    }
    fireEvent.change(name, { target: { value: "  Dana Rossi " } })
    fireEvent.click(screen.getByRole("button", { name: "Save Changes" }))
    await waitFor(() => expect(updateProfile).toHaveBeenCalledWith({ displayName: "Dana Rossi", email: "a@example.com" }))
  })

  it("saves the email of a user with no display name, sending none", async () => {
    profile.name = null
    updateProfile.mockClear()
    render(<SettingsShell />)
    fireEvent.click(screen.getByRole("button", { name: "Edit" }))
    fireEvent.change(screen.getByLabelText("Email"), { target: { value: "b@example.com" } })
    fireEvent.click(screen.getByRole("button", { name: "Save Changes" }))
    await waitFor(() => expect(updateProfile).toHaveBeenCalledWith({ email: "b@example.com" }))
    profile.name = "Dana"
  })

  it("has no company switch: the company side is the only product", () => {
    render(<SettingsShell />)
    expect(screen.queryByRole("switch", { name: "Show company features" })).toBeNull()
  })

  it("shows nothing of Personal Finance while it is off", () => {
    render(<SettingsShell />)
    expect(screen.queryByText("Finance preference rows")).toBeNull()
    expect(screen.queryByRole("heading", { name: "Danger Zone" })).toBeNull()
  })

  describe("with Personal Finance on", () => {
    beforeEach(() => {
      finance.on = true
    })

    it("adds its preference rows to Preferences, and its Categories & Tags, Data and Danger Zone sections after Plugins", () => {
      render(<SettingsShell />)
      expect(screen.getByText("Finance preference rows")).toBeInTheDocument()
      const names = ["Profile", "Preferences", "Plugins", "Categories & Tags", "Data", "Danger Zone"]
      expect(screen.getAllByRole("heading", { level: 2 }).map((h) => h.textContent)).toEqual(names)
    })

    it("lists the Plugins row of Personal Finance as On", () => {
      render(<SettingsShell />)
      const row = screen.getByText("Personal Finance").closest("div")!.parentElement!
      expect(within(row).getByText("On")).toBeInTheDocument()
    })

    it("hands its Data section the app's own rows, instead of a second Data section", () => {
      render(<SettingsShell />)
      expect(screen.getAllByRole("heading", { name: "Data" })).toHaveLength(1)
    })

    it("gives the index a link to each section", () => {
      render(<SettingsShell />)
      const index = screen.getByRole("navigation", { name: "On this page" })
      expect(within(index).getAllByRole("link").map((l) => l.textContent)).toEqual(["Profile", "Preferences", "Plugins", "Categories & Tags", "Data", "Danger Zone"])
    })
  })
})
