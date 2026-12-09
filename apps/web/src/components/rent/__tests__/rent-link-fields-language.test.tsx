/**
 * The rent link fields of the Cash Book's movement dialog and the cost dialog, in both languages: one lease of
 * Via Aurora 7 (Marco Gallo, Room 4, Sep 2026 to Aug 2027), its month following the row's date.
 */
import { cleanup, render, screen, within } from "@testing-library/react"
import { afterEach, describe, expect, it, vi } from "vitest"

import { LocaleProvider } from "@/components/locale-provider"
import { useSettingsStore } from "@/stores/settings-store"

import { NO_RENT_LINK, RentLinkFields, type RentLink } from "../rent-link-fields"

import type { CompanyMovement } from "@/types"

vi.mock("@/modules", async (actual) => ({ ...(await actual<Record<string, unknown>>()), isModuleOn: () => true }))
vi.mock("@/hooks/use-auth", () => ({ useAuth: () => ({ user: { id: "u1" } }) }))
vi.mock("@/hooks/use-leases", () => ({
  useLeases: () => ({
    data: [{ id: "l1", userId: "u1", tenantId: "t1", property: "Via Aurora 7", room: "Room 4", rent: 650, contribution: null, startDate: "2026-09-01", endDate: "2027-08-31", paidBy: null, agreedMonths: {} }],
  }),
  useTenants: () => ({ data: [{ id: "t1", firstName: "Marco", surname: "Gallo" }] }),
}))

afterEach(() => {
  cleanup()
  useSettingsStore.setState({ language: "en" })
})

const LINKED: RentLink = { leaseId: "l1", month: "2026-10", part: "rent" }
const deposit = (direction: "in" | "out", amount: number) =>
  ({ id: `d-${direction}`, kind: "deposit_held", direction, amount, leaseId: "l1", date: new Date(2026, 8, 2), accountId: "a1", counterparty: "Marco Gallo" }) as unknown as CompanyMovement

function show(language: "en" | "it", mode: "payment" | "offset" | "deposit", value: RentLink, extra: { deposit?: Parameters<typeof RentLinkFields>[0]["deposit"] } = {}) {
  useSettingsStore.setState({ language })
  render(
    <LocaleProvider>
      <RentLinkFields project="Via Aurora 7" mode={mode} date="2026-10-03" value={value} onChange={() => {}} {...extra} />
    </LocaleProvider>,
  )
  return screen.getByRole("region")
}

describe("the rent link fields in Italian", () => {
  it("a payment: the heading, the lease, the month, the part and the hint", () => {
    const section = show("it", "payment", LINKED)
    expect(within(section).getByRole("heading", { name: "Affitto" })).toBeInTheDocument()
    expect(within(section).getByRole("combobox", { name: "Contratto (facoltativo)" })).toHaveTextContent("Marco Gallo · Room 4 · set 2026 – ago 2027")
    expect(within(section).getByRole("combobox", { name: "Per il mese" })).toHaveTextContent("ottobre 2026")
    expect(within(section).getByText("Parte")).toBeInTheDocument()
    expect(within(section).getByRole("button", { name: "Contributo spese" })).toBeInTheDocument()
    expect(section).toHaveTextContent("Mostrato perché Via Aurora 7 ha dei contratti. Per un solo bonifico con entrambe le parti usa Registra pagamento nella pagina Affitti: salva le due righe.")
  })

  it("an offset: its heading and its hint", () => {
    const section = show("it", "offset", NO_RENT_LINK)
    expect(within(section).getByRole("heading", { name: "Compensazione sull'affitto" })).toBeInTheDocument()
    expect(within(section).getByRole("combobox", { name: "Contratto (facoltativo)" })).toHaveTextContent("Nessuno")
    expect(section).toHaveTextContent("Resta nei costi di Via Aurora 7.")
  })

  it("a deposit: what is held, and what giving it back leaves", () => {
    const section = show("it", "deposit", LINKED, { deposit: { movements: [deposit("in", 1300)], direction: "out", amount: 300 } })
    expect(within(section).getByRole("heading", { name: "Cauzione" })).toBeInTheDocument()
    expect(within(section).getByRole("combobox", { name: "Contratto" })).toBeInTheDocument()
    expect(section).toHaveTextContent(/Trattenuti 1\.300\s€ per questo contratto\. Restituendo questo importo restano 1\.000\s€\./)
  })

  it("a deposit nobody linked yet says what to do", () => {
    expect(show("it", "deposit", NO_RENT_LINK, { deposit: { movements: [], direction: "in", amount: 0 } })).toHaveTextContent("Collegala al contratto, così la pagina Affitti mostra quanto è trattenuto.")
  })
})

describe("the rent link fields in English", () => {
  it("keep the words they always had", () => {
    const section = show("en", "payment", LINKED)
    expect(within(section).getByRole("heading", { name: "Rent" })).toBeInTheDocument()
    expect(within(section).getByRole("combobox", { name: "Lease (optional)" })).toHaveTextContent("Marco Gallo · Room 4 · Sep 2026 – Aug 2027")
    expect(within(section).getByRole("combobox", { name: "For Month" })).toHaveTextContent("October 2026")
    expect(within(section).getByRole("button", { name: "Contribution" })).toBeInTheDocument()
    expect(section).toHaveTextContent("Shown because Via Aurora 7 has leases.")
  })

  it("a deposit says Giving all of it back when it is all", () => {
    const section = show("en", "deposit", LINKED, { deposit: { movements: [deposit("in", 300)], direction: "out", amount: 300 } })
    expect(section).toHaveTextContent(/Held €300 for this lease\. Giving all of it back leaves €0\./)
  })
})
