/**
 * A client's page in both languages, over a fixed clock (15 Sep 2026). Delta has Graph (20 days from July, Giulia on it),
 * a closed Pilot, an overdue invoice, two tasks, two meetings and three deals. client-page.test.tsx is the English
 * behaviour and the figures; this is the words: the page, the contract card, then the dialogs a card opens.
 */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest"

import { LocaleProvider } from "@/components/locale-provider"
import { useSettingsStore } from "@/stores/settings-store"

import { ClientPage } from "../client-page"

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }), usePathname: () => "/clients/c4", useSearchParams: () => new URLSearchParams("") }))
vi.mock("@/modules", async (actual) => ({ ...(await actual<Record<string, unknown>>()), isModuleOn: () => true }))
vi.mock("@/hooks/use-auth", () => ({ useAuth: () => ({ user: { id: "u1" } }) }))

const at = new Date(2026, 8, 1)
const base = { userId: "u1", createdAt: at, updatedAt: at }
const hours = (date: string, h: number, collaboratorId: string | null = null) => ({
  id: `e5_${date}${collaboratorId ?? ""}`, ...base, engagementId: "e5", collaboratorId, date, hours: h, notes: null,
})
const DATA: Record<string, unknown> = {
  getClients: [{
    id: "c4", ...base, name: "Delta", contactName: "Marta Keller", email: "procurement@delta.example", contactPhone: "+39 02 5550 1180",
    vatNumber: "IT04821930157", notes: "Retail chain, 140 stores.", isActive: true, createdAt: new Date(2026, 5, 2),
  }],
  getEngagements: [
    {
      id: "e5", ...base, clientId: "c4", name: "Graph", opportunityId: null, dailyRate: 520, vatApplicable: true, contractedDays: 20,
      defaultDaysPerMonth: 5, startMonth: "2026-07", endMonth: null, endDate: null, isActive: true, notes: null,
    },
    {
      id: "e6", ...base, clientId: "c4", name: "Pilot", opportunityId: null, dailyRate: 400, vatApplicable: true, contractedDays: null,
      defaultDaysPerMonth: 2, startMonth: "2026-01", endMonth: "2026-03", endDate: "2026-03-31", isActive: false, notes: null,
    },
  ],
  getTimecards: [hours("2026-07-10", 40), hours("2026-08-10", 40), hours("2026-09-10", 16), hours("2026-07-11", 16, "g")],
  getCollaborators: [{ id: "g", ...base, name: "Giulia Neri", type: "freelancer", notes: null, isActive: true, fee: null }],
  getAssignments: [{ id: "a1", ...base, collaboratorId: "g", engagementId: "e5", dailyRate: 300, from: "2026-07", until: null, defaultDays: 2, monthDays: {} }],
  getInvoices: [{
    id: "i5", ...base, clientId: "c4", engagementId: null, fromMonth: null, number: "7/2026", yearMonth: "2026-07", amount: 2600, vat: 572,
    dueDate: new Date(2026, 7, 31), paidDate: null, paidAccountId: null, files: [],
  }],
  getTasks: [
    { id: "t1", ...base, clientId: "c4", engagementId: "e5", title: "Load store hierarchy", dueDate: new Date(2026, 8, 10), notes: null, isDone: false, startedAt: null, labels: ["data"] },
    { id: "t2", ...base, clientId: "c4", engagementId: null, title: "Kickoff call", dueDate: null, notes: null, isDone: true, startedAt: null, labels: [] },
  ],
  getMeetings: [
    { id: "m1", ...base, clientId: "c4", engagementId: "e5", date: "2026-09-09", time: "10:00", health: "green", text: "Weekly status: on track\nStore hierarchy imported." },
    { id: "m2", ...base, clientId: "c4", engagementId: null, date: "2026-08-25", time: null, health: "yellow", text: "Duplicate SKUs" },
  ],
  getOpportunities: [
    {
      id: "o1", ...base, clientId: "c4", title: "Store Analytics Phase 2", stage: "negotiation", probability: 70, dailyRate: 540, estimatedDaysPerMonth: 10,
      estimatedDurationMonths: 6, expectedStartMonth: "2026-12", vatApplicable: true, nextActionDate: new Date(2026, 8, 22), nextActionNote: "agree on rate",
      notes: null, lostReason: null, closedAt: null, engagementId: null,
    },
    {
      id: "o2", ...base, clientId: "c4", title: "Graph", stage: "won", probability: 100, dailyRate: 520, estimatedDaysPerMonth: 5, estimatedDurationMonths: 4,
      expectedStartMonth: "2026-07", vatApplicable: true, nextActionDate: null, nextActionNote: null, notes: null, lostReason: null, closedAt: new Date(2026, 5, 20), engagementId: "e5",
    },
    {
      id: "o3", ...base, clientId: "c4", title: "Chatbot", stage: "lost", probability: 0, dailyRate: 500, estimatedDaysPerMonth: 4, estimatedDurationMonths: 2,
      expectedStartMonth: null, vatApplicable: true, nextActionDate: null, nextActionNote: null, notes: null, lostReason: null, closedAt: new Date(2026, 6, 3), engagementId: null,
    },
  ],
  getSolutions: [],
}
vi.mock("@/lib/backend", () => ({
  getBackend: () => ({ db: new Proxy({}, { get: (_db, method) => () => Promise.resolve(DATA[String(method)] ?? []) }) }),
}))

beforeAll(() => vi.setSystemTime(new Date(2026, 8, 15)))
afterAll(() => vi.useRealTimers())
afterEach(() => useSettingsStore.setState({ language: "en" }))

async function renderPage(language: "en" | "it") {
  useSettingsStore.setState({ language })
  render(
    <LocaleProvider>
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <ClientPage clientId="c4" />
      </QueryClientProvider>
    </LocaleProvider>,
  )
  await screen.findByRole("heading", { name: "Delta", level: 1 })
}
const text = (el: HTMLElement) => el.textContent!.replace(/[  ]/g, " ")

const CASES = [
  {
    language: "it" as const,
    page: [
      "Cliente da gen 2026", "P. IVA IT04821930157", "Modifica cliente", "1 contratto attivo · 2.600,00 € al mese a piano",
      "Margine T3 86% · 7.640,00 € su 8.840,00 € di ricavi", "1 fattura non pagata, 1 scaduta · Vedi fatture", "Ultimo incontro verde · 9 set",
      "Fatturato 2026", "netto · 1 fattura, lug", "Non pagate", "IVA inclusa · 1 scaduta", "Giorni rimasti sui contratti", "6 giorni",
      "di 20 · si esaurisce ott 2026", "Prossima fattura", "2 fatture · pronte ora",
    ],
    index: ["Contratti", "Fatturazione", "Fatture", "Attività", "Incontri", "Opportunità", "Soluzioni"],
    contract: [
      "1 attivo · 1 chiuso", "Nuovo contratto", "Margine T3 86%", "Verde · 9 set", "5 giorni/mese × 520 € · 20 giorni · si esaurisce ott 2026",
      "Registra ore", "Aggiungi addendum", "14 di 20 giorni usati · 70%", "Restano 6 giorni a piano · si esaurisce ott 2026",
      "lug7 gg", "set2 di 5", "Usato", "Pianificato", "lug 2026 – ott 2026, un blocco al mese, larghezza in base a giorni",
      "Usati 14: tu 12, Giulia Neri 2", "MeseGiorni fatturatiRicaviGiulia NeriCostoMargine", "luglio 2026 · registrato", "T3 2026",
      "Cifre pianificate. Un mese concluso usa i giorni registrati.", "Settembre in corso: 16 h · 2 gg di 5 gg a piano",
      "Pianificato: ott 5 gg — 2.600,00 € (dal piano, non dalle ore)", "Mostra 1 contratto chiuso",
    ],
    sections: [
      "Ore a confronto con il fatturato · netto, IVA esclusa", "Da fatturare", "2 fatture · 96 h", "Dalle ore dei mesi conclusi.", "2.600,00 € netti + IVA 572,00 €", "Crea fattura",
      "MeseOreValore oreFatturatoStato", "In corso", "Non ancora", "2.600,00 € da fatturare", "7/2026 scaduta", "Da luglio", "4.680,00 € ancora da fatturare",
      "16 h · 1.040,00 € lavorate · 0,00 € fatturati",
      "1 · aprine una per modificarla o emettere una nota di credito", "Tutte le fatture",
      "1 aperta · 1 completata", "Aggiungi attività", "In ritardo · 10 set", "Da fare", "Mostra attività completate (1)",
      "2 · i più recenti prima", "9 set 2026, 10:00", "25 ago 2026", "Registra incontro", "Sul cliente",
      "1 aperta · 1 vinta · 1 persa", "Nuova opportunità", "Inizia dic 2026 · 6 mesi", "Negoziazione", "3.780,00 €/mese ponderati", "70% di probabilità di chiusura",
      "540 €/gg × 10 giorni/mese = 5.400,00 € × 70% · 32.400,00 € su 6 mesi", "Chiusa il 3 lug 2026", "Persa", "Nessun motivo indicato", "Chiusa il 20 giu 2026", "Vinta",
      "4 mesi", "520 €/gg × 5 giorni/mese · lug 2026", "0 · cosa hai costruito per loro", "Nuova soluzione", "Ancora nessuna soluzione.",
    ],
    newContract: {
      title: "Nuovo contratto", description: "I giorni contrattati sono il budget: quando finiscono i ricavi scendono a zero, e il piano ti avvisa in anticipo.",
      labels: ["Cliente", "Nome", "Unità", "Tariffa giornaliera", "Giorni al mese", "Giorni contrattati", "Inizio", "IVA applicabile", "Data di fine", "Riepilogo"],
      rate: "Tariffa giornaliera", error: "La tariffa deve essere maggiore di zero", cancel: "Annulla", submit: "Crea contratto",
    },
    amend: {
      title: "Aggiungi addendum", sections: ["Storico", "Firmato · 520 €/gg · 20 giorni · da lug 2026", "Nuovo addendum", "Ancora nessun addendum."],
      labels: ["Da", "Nuova tariffa giornaliera", "Aggiungi giorni", "Nuova data di fine", "Nota"], empty: "Compila una nuova tariffa giornaliera, i giorni da aggiungere o una nuova data di fine per vedere il risultato.",
      rate: "Nuova tariffa giornaliera", days: "Aggiungi giorni", rateError: "La nuova tariffa giornaliera deve essere maggiore di 0 e al massimo 100000 €/gg.",
      preview: "Da ott 2026: 520 €/gg · 30 giorni (20 + 10)", cancel: "Annulla", submit: "Salva addendum",
    },
    close: {
      more: "Altre azioni per Graph", item: "Elimina contratto", title: "Chiudi contratto",
      text: "“Graph” ha 112 h registrate, quindi non può essere eliminato: sono le sue ore a confermare le fatture del cliente. Chiudilo invece: conserva ore e fatture e dopo l'ultimo giorno non accetta nuove ore.",
    },
  },
  {
    language: "en" as const,
    page: [
      "Client since Jan 2026", "VAT IT04821930157", "Edit Client", "1 active contract · €2,600.00 a month at plan",
      "Q3 margin 86% · €7,640.00 on €8,840.00 revenue", "1 invoice unpaid, 1 overdue · See Invoices", "Last meeting green · 9 Sep",
      "Billed in 2026", "net · 1 invoice, Jul", "Unpaid", "incl. VAT · 1 overdue", "Days left on contracts", "6 days",
      "of 20 · runs out Oct 2026", "Next invoice", "2 invoices · ready now",
    ],
    index: ["Contracts", "Billing", "Invoices", "Tasks", "Meetings", "Opportunities", "Solutions"],
    contract: [
      "1 active · 1 closed", "New Contract", "Q3 margin 86%", "Green · 9 Sep", "5 days/month × €520 · 20 days · runs out Oct 2026",
      "Log Time", "Amend Contract", "14 of 20 days used · 70%", "6 days left at plan · runs out Oct 2026",
      "Jul7 d", "Sep2 of 5", "Used", "Planned", "Jul 2026 to Oct 2026, one block per month, width by days",
      "Used 14: you 12, Giulia Neri 2", "MonthDays billedRevenueGiulia NeriTheir costMargin", "July 2026 · logged", "Q3 2026",
      "Planned figures. A month that has ended uses the days logged.", "September in progress: 16 h · 2 d of 5 d planned",
      "Planned: Oct 5 d — €2,600.00 (from the plan, not hours)", "Show 1 Closed Contract",
    ],
    sections: [
      "Hours against what you invoiced · net, before VAT", "Ready to invoice", "2 invoices · 96 h", "From the hours in ended months.", "€2,600.00 net + VAT €572.00", "Create Invoice",
      "MonthHoursHours valueInvoicedStatus", "In progress", "Not yet", "€2,600.00 to invoice", "7/2026 overdue", "Since July", "€4,680.00 still to invoice",
      "16 h · €1,040.00 worked · €0.00 invoiced",
      "1 · open one to edit it or issue a credit note", "All Invoices",
      "1 open · 1 done", "Add Task", "Overdue · 10 Sep", "To do", "Show Done Tasks (1)",
      "2 · newest first", "9 Sep 2026, 10:00", "25 Aug 2026", "Log Meeting", "About the client",
      "1 open · 1 won · 1 lost", "New Opportunity", "Starts Dec 2026 · 6 months", "Negotiation", "€3,780.00/month weighted", "70% likely to close",
      "€540/day × 10 days/month = €5,400.00 × 70% · €32,400.00 over 6 months", "Closed 3 Jul 2026", "Lost", "No reason given", "Closed 20 Jun 2026", "Won",
      "4 months", "€520/day × 5 days/month · Jul 2026", "0 · what you built for them", "New Solution", "No solutions yet.",
    ],
    newContract: {
      title: "New Contract", description: "Contracted days are the budget: when they run out, revenue drops to zero, and the plan tells you ahead of time.",
      labels: ["Client", "Name", "Unit", "Day rate", "Days/month", "Contracted days", "Start", "VAT applicable", "End date", "Summary"],
      rate: "Day rate", error: "Rate must be positive", cancel: "Cancel", submit: "Create Contract",
    },
    amend: {
      title: "Amend Contract", sections: ["History", "Signed · €520/day · 20 days · from Jul 2026", "New Amendment", "No amendments yet."],
      labels: ["From", "New Day Rate", "Add Days", "New End Date", "Note"], empty: "Fill in a new day rate, days to add or a new end date to see the result.",
      rate: "New Day Rate", days: "Add Days", rateError: "New Day Rate is more than 0 and at most 100000 €/day.",
      preview: "From Oct 2026: €520/day · 30 days (20 + 10)", cancel: "Cancel", submit: "Save Amendment",
    },
    close: {
      more: "More actions for Graph", item: "Delete Contract", title: "Close Contract",
      text: "“Graph” has 112 h logged, so it can’t be deleted: its hours are what the client’s invoices are checked against. Close it instead — it keeps its hours and invoices, and takes no new hours after its last day.",
    },
  },
]

describe.each(CASES)("a client's page under $language", (w) => {
  it("reads the header, the state line, the figures and the index in the language", async () => {
    await renderPage(w.language)
    const body = text(document.body)
    for (const part of w.page) expect(body).toContain(part)
    const index = within(screen.getByRole("navigation", { name: w.language === "it" ? "Sezioni" : "Sections" }))
    for (const label of w.index) expect(index.getByText(label)).toBeInTheDocument()
  })

  it("reads the contract card, its days bar, its margin table and its progress in the language", async () => {
    await renderPage(w.language)
    const body = text(document.body)
    for (const part of w.contract) expect(body).toContain(part)
  })

  it("reads billing, invoices, tasks, meetings, opportunities and solutions in the language", async () => {
    await renderPage(w.language)
    const body = text(document.body)
    for (const part of w.sections) expect(body).toContain(part)
  })

  it("opens New Contract on the client with its labels, its hint and a form error in the language", async () => {
    await renderPage(w.language)
    fireEvent.click(screen.getByRole("button", { name: w.newContract.title }))
    const dialog = await screen.findByRole("dialog", { name: w.newContract.title })
    expect(dialog).toHaveAccessibleDescription(w.newContract.description)
    const body = text(dialog)
    for (const label of w.newContract.labels) expect(body).toContain(label)
    fireEvent.change(within(dialog).getByLabelText(w.newContract.rate), { target: { value: "0" } })
    fireEvent.click(within(dialog).getByRole("button", { name: w.newContract.submit }))
    expect(await within(dialog).findByText(w.newContract.error)).toBeInTheDocument()
    expect(within(dialog).getByRole("button", { name: w.newContract.cancel })).toBeInTheDocument()
  })

  it("words the Amend dialog, its history, its fields, its preview and a refusal in the language", async () => {
    await renderPage(w.language)
    fireEvent.click(screen.getByRole("button", { name: w.contract[6] }))
    const dialog = await screen.findByRole("dialog", { name: w.amend.title })
    const body = text(dialog)
    for (const part of [...w.amend.sections, ...w.amend.labels, w.amend.empty]) expect(body).toContain(part)
    fireEvent.change(within(dialog).getByLabelText(w.amend.days), { target: { value: "10" } })
    await waitFor(() => expect(text(dialog)).toContain(w.amend.preview))
    fireEvent.change(within(dialog).getByLabelText(w.amend.rate), { target: { value: "0" } })
    await waitFor(() => expect(within(dialog).getByRole("alert")).toHaveTextContent(w.amend.rateError))
    expect(within(dialog).getByRole("button", { name: w.amend.cancel })).toBeInTheDocument()
    expect(within(dialog).getByRole("button", { name: w.amend.submit })).toBeInTheDocument()
  })

  it("closes a contract that has hours, in the language", async () => {
    await renderPage(w.language)
    const more = screen.getByRole("button", { name: w.close.more })
    fireEvent.pointerDown(more, { button: 0, ctrlKey: false })
    fireEvent.click(more)
    fireEvent.click(await screen.findByRole("menuitem", { name: w.close.item }))
    const dialog = await screen.findByRole("alertdialog", { name: w.close.title })
    expect(dialog).toHaveAccessibleDescription(w.close.text)
  })
})
