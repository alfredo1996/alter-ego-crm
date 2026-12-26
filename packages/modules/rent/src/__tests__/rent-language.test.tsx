/**
 * The Rent page and its dialogs in both languages, over a fixed clock (15 Oct 2026). The figures and the flows are
 * rent-page.test.tsx's (English); this checks the words, the money's and the dates' language, and what a dialog
 * saves when the owner types none (the default description, in the language in use, never translated afterwards).
 */
import { eurShort } from "@alter-ego/kernel/currency"
import { setAppLanguage } from "@alter-ego/kernel/locale"
import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import { NextIntlClientProvider } from "next-intl"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { createMockRent } from "../adapter-mock"
import english from "../messages/en.json"
import italian from "../messages/it.json"
import { RentPage } from "../pages/rent-page"
import { createLeaseSchema, createTenantSchema, tenantSchema } from "../schemas"

import type { RentAdapter, RentCostInput, RentMovementInput } from "../adapter"
import type { AppLanguage } from "@alter-ego/kernel/locale"

const U = "u1"
let db: RentAdapter
let n = 0
let savedMovements: RentMovementInput[]
let savedCosts: RentCostInput[]

/** Money as the page prints it, its no-break space read as the plain one a text match compares. */
const eur = (n: number) => eurShort(n, "it").replace(/\s/g, " ")
const MESSAGES = { en: english, it: italian }

async function seed() {
  const elena = await db.createTenant(U, { firstName: "Elena", surname: "Ivanova", taxId: null, street: null, postcode: null, city: null, country: null })
  await db.createLease(U, { tenantId: elena.id, property: "Via Aurora 7", room: "Room 1", rent: 1050, contribution: 150, startDate: "2026-01-01", endDate: "2026-12-31", paidBy: null })
}

function show(lang: AppLanguage) {
  setAppLanguage(lang)
  return render(
    <NextIntlClientProvider locale={lang} messages={MESSAGES[lang]}>
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <RentPage
          db={{
            ...db,
            createCompanyMovement: async (_u, input) => void savedMovements.push(input),
            createCompanyExpense: async (_u, input) => void savedCosts.push(input),
          }}
          userId={U}
          movements={[]}
          costs={[]}
          accounts={[{ id: "a1", name: "Bank One" }]}
          figures={() => ({ income: 8400, costs: 1000, result: 7400 })}
          costCentresHref={() => "/cash-book"}
          onOpenPayment={() => {}}
          onReturnDeposit={() => {}}
          onCashBookChanged={() => {}}
          today="2026-10-15"
        />
      </QueryClientProvider>
    </NextIntlClientProvider>,
  )
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] })
  vi.setSystemTime(new Date("2026-10-15T12:00:00"))
  db = createMockRent(() => `id-${++n}`).rent
  savedMovements = []
  savedCosts = []
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
  setAppLanguage("en")
})

describe("the Rent page", () => {
  it.each([
    ["en", "Rent", "New Tenant", "New Lease"],
    ["it", "Affitti", "Nuovo inquilino", "Nuovo contratto"],
  ] as const)("%s: its heading and main actions", async (lang, heading, tenant, lease) => {
    await seed()
    show(lang)
    expect(await screen.findByRole("heading", { level: 1, name: heading })).toBeInTheDocument()
    expect(screen.getByRole("button", { name: tenant })).toBeInTheDocument()
    expect(screen.getByRole("button", { name: lease })).toBeInTheDocument()
  })

  it("speaks Italian from the summary to the grid: month names, money and the status in words", async () => {
    await seed()
    show("it")
    await screen.findByText("Elena Ivanova")
    const house = screen.getByRole("region", { name: "Via Aurora 7" })
    expect(house).toHaveTextContent("1 contratto · 1 camera")
    expect(house).toHaveTextContent(`${eur(1050)} + ${eur(150)} di contributo spese`)
    expect(house).toHaveTextContent("gen 2026 – dic 2026")
    expect(house).toHaveTextContent("Centri di costo")
    expect(screen.getByText("1 contratto", { selector: "b" })).toBeInTheDocument()
    expect(screen.getByText(/in 1 immobile/)).toBeInTheDocument()
    expect(screen.getByRole("group", { name: "Anno" })).toBeInTheDocument()
    // Gennaio to settembre had a lease and no payment: Missing. October is the month under way.
    expect(within(house).getAllByText("Non pagato")).toHaveLength(9)
    expect(within(house).getByRole("button", { name: "Elena Ivanova, ottobre: non ancora" })).toBeInTheDocument()
    expect(within(house).getByRole("columnheader", { name: "ott · ora" })).toBeInTheDocument()
    expect(screen.getByText(/Clicca su un mese/)).toBeInTheDocument()
  })

  it("says No leases in the year in Italian", async () => {
    await seed()
    show("it")
    await screen.findByText("Elena Ivanova")
    fireEvent.click(screen.getByRole("button", { name: "Anno successivo" }))
    expect(await screen.findByText("Nessun contratto nel 2027")).toBeInTheDocument()
  })

  it("keeps the English words under English", async () => {
    await seed()
    show("en")
    await screen.findByText("Elena Ivanova")
    expect(screen.getByRole("region", { name: "Via Aurora 7" })).toHaveTextContent("1 lease · 1 room")
    expect(screen.getByRole("button", { name: "Elena Ivanova, October: not yet" })).toBeInTheDocument()
  })
})

describe("the dialogs in Italian", () => {
  it("New Tenant words its labels and its form errors", async () => {
    await seed()
    show("it")
    await screen.findByText("Elena Ivanova")
    fireEvent.click(screen.getByRole("button", { name: "Nuovo inquilino" }))
    const dialog = await screen.findByRole("dialog", { name: "Nuovo inquilino" })
    for (const label of ["Nome", "Cognome", "Codice fiscale (facoltativo)", "Via e numero", "CAP", "Città", "Provincia", "Paese"]) {
      expect(within(dialog).getByLabelText(label)).toBeInTheDocument()
    }
    fireEvent.click(within(dialog).getByRole("button", { name: "Salva" }))
    expect(await within(dialog).findByText("Il nome è obbligatorio")).toBeInTheDocument()
    expect(within(dialog).getByText("Il cognome è obbligatorio")).toBeInTheDocument()
    expect(within(dialog).getByRole("button", { name: "Annulla" })).toBeInTheDocument()
  })

  it("New Lease words its labels and its form errors", async () => {
    await seed()
    show("it")
    await screen.findByText("Elena Ivanova")
    fireEvent.click(screen.getByRole("button", { name: "Nuovo contratto" }))
    const dialog = await screen.findByRole("dialog", { name: "Nuovo contratto" })
    for (const label of ["Camera (facoltativo)", "Affitto mensile", "Contributo spese mensile (facoltativo)", "Inizio", "Fine", "Pagato da (facoltativo)"]) {
      expect(within(dialog).getByLabelText(label)).toBeInTheDocument()
    }
    fireEvent.click(within(dialog).getByRole("button", { name: "Salva" }))
    expect(await within(dialog).findByText("L'inquilino è obbligatorio")).toBeInTheDocument()
    expect(within(dialog).getByText("L'immobile è obbligatorio")).toBeInTheDocument()
    expect(within(dialog).getByText("L'affitto è obbligatorio")).toBeInTheDocument()
    expect(within(dialog).getByText("La data di inizio è obbligatoria")).toBeInTheDocument()
  })

  it("Edit Lease says where the lease stands, and End Tenancy words its problem", async () => {
    await seed()
    show("it")
    fireEvent.click(await screen.findByRole("button", { name: "Modifica il contratto di Elena Ivanova, Room 1" }))
    const edit = await screen.findByRole("dialog", { name: "Modifica contratto" })
    expect(edit).toHaveTextContent("termina tra 2 mesi")
    fireEvent.click(within(edit).getByRole("button", { name: "Termina contratto" }))
    const end = await screen.findByRole("dialog", { name: "Termina contratto" })
    fireEvent.click(within(end).getByRole("button", { name: "Termina contratto" }))
    expect(await within(end).findByText("L'ultimo giorno è obbligatorio")).toBeInTheDocument()
    fireEvent.change(within(end).getByLabelText("Ultimo giorno"), { target: { value: "2026-12-31" } })
    fireEvent.click(within(end).getByRole("button", { name: "Termina contratto" }))
    expect(await within(end).findByText("L'ultimo giorno deve precedere la fine del contratto")).toBeInTheDocument()
  })

  it("Record Payment saves the workbook's Italian words, and the offset's cost in Italian", async () => {
    await seed()
    show("it")
    fireEvent.click(await screen.findByRole("button", { name: "Elena Ivanova, ottobre: non ancora" }))
    const cell = await screen.findByRole("dialog", { name: "Ottobre 2026" })
    expect(cell).toHaveTextContent("Nessun pagamento registrato per questo mese.")
    fireEvent.click(within(cell).getByRole("button", { name: "Registra pagamento" }))
    const dialog = await screen.findByRole("dialog", { name: "Registra pagamento" })
    fireEvent.click(within(dialog).getByRole("checkbox", { name: "Meno una compensazione" }))
    fireEvent.change(within(dialog).getByLabelText("Importo della compensazione"), { target: { value: "100" } })
    fireEvent.change(within(dialog).getByLabelText("Per cosa"), { target: { value: "Idraulico" } })
    expect(dialog).toHaveTextContent(`Salva affitto ${eur(1050)} e contributo spese ${eur(150)} come Affitti e altri ricavi, e un costo di ${eur(100)}, per ottobre 2026 in Via Aurora 7.`)
    fireEvent.click(within(dialog).getByRole("button", { name: "Registra pagamento" }))
    await waitFor(() => expect(savedMovements).toHaveLength(2))
    expect(savedMovements.map((m) => m.description)).toEqual(["Affitto ottobre 2026, Room 1", "Contributo ottobre 2026, Room 1"])
    expect(savedCosts.map((c) => c.description)).toEqual(["Idraulico, detratto dall'affitto di Elena Ivanova"])
  })

  it("Record Payment saves the English words under English, as it always did", async () => {
    await seed()
    show("en")
    fireEvent.click(await screen.findByRole("button", { name: "Elena Ivanova, October: not yet" }))
    fireEvent.click(within(await screen.findByRole("dialog", { name: "October 2026" })).getByRole("button", { name: "Record Payment" }))
    fireEvent.click(within(await screen.findByRole("dialog", { name: "Record Payment" })).getByRole("button", { name: "Record Payment" }))
    await waitFor(() => expect(savedMovements).toHaveLength(2))
    expect(savedMovements.map((m) => m.description)).toEqual(["Rent October 2026, Room 1", "Contribution October 2026, Room 1"])
  })
})

describe("the schemas", () => {
  const say = (lang: AppLanguage) => tenantSchema(lang)
  it("word a failed parse in the language they are built for", () => {
    const issue = (lang: AppLanguage) => say(lang).safeParse({ firstName: "", surname: "X" }).error?.issues[0].message
    expect(issue("en")).toBe("First name is required")
    expect(issue("it")).toBe("Il nome è obbligatorio")
  })

  it("the default schemas stay English: the MCP tools and the adapters read them", () => {
    expect(createTenantSchema.safeParse({ firstName: "", surname: "X" }).error?.issues[0].message).toBe("First name is required")
    expect(createLeaseSchema.safeParse({ tenantId: "" }).error?.issues.map((i) => i.message)).toContain("Tenant is required")
  })
})
