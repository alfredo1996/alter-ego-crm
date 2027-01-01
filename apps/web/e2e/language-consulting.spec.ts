import { test, expect } from "./fixtures"
import { englishLeft } from "./helpers/no-english"
import { navigateTo, signIn, uniqueName } from "./helpers/test-utils"

import type { BackendAdapter } from "@/lib/backend"
import type { Locator, Page } from "@playwright/test"

type MockWindow = Window & { __mockBackend?: BackendAdapter }

// An Italian browser, and the language setting left on its default (Browser).
test.use({ locale: "it-IT" })

const thisMonth = new Date().toISOString().slice(0, 7)
const yesterday = new Date(Date.now() - 86_400_000)

/** A page of the scan: where it is, what it is called, and the dialogs it opens. Each slice of #93 adds its pages here. */
type ScannedPage = {
  /** The sidebar link, the route and the h1. */
  name: string
  path: string
  /** What opens a dialog, the dialog's name, and (when it has one) the button whose empty press shows its form errors. */
  dialogs: { open: (page: Page) => Promise<void>; dialog: string; role?: "dialog" | "alertdialog"; submit?: string }[]
}

const SCANNED: ScannedPage[] = [
  {
    name: "Pipeline",
    path: "/pipeline",
    dialogs: [
      { open: (p) => p.getByRole("button", { name: "Nuova opportunità" }).click(), dialog: "Nuova opportunità", submit: "Crea opportunità" },
      {
        open: async (p) => {
          await p.getByRole("button", { name: /^Altre azioni per / }).first().click()
          await p.getByRole("menuitem", { name: "Modifica opportunità" }).click()
        },
        dialog: "Modifica opportunità",
      },
      {
        open: async (p) => {
          await p.getByRole("button", { name: /^Altre azioni per / }).first().click()
          await p.getByRole("menuitem", { name: "Elimina opportunità" }).click()
        },
        dialog: "Elimina opportunità",
        role: "alertdialog",
      },
    ],
  },
  {
    name: "Clienti",
    path: "/clients",
    dialogs: [
      { open: (p) => p.getByRole("button", { name: "Nuovo cliente" }).click(), dialog: "Nuovo cliente", submit: "Crea cliente" },
      {
        open: async (p) => {
          await p.getByRole("button", { name: /^Altre azioni per / }).first().click()
          await p.getByRole("menuitem", { name: "Modifica cliente" }).click()
        },
        dialog: "Modifica cliente",
      },
      {
        open: async (p) => {
          await p.getByRole("button", { name: /^Altre azioni per / }).first().click()
          await p.getByRole("menuitem", { name: "Elimina cliente" }).click()
        },
        dialog: "Elimina cliente",
        role: "alertdialog",
      },
    ],
  },
  { name: "Contratti", path: "/contracts", dialogs: [] },
  {
    name: "Collaboratori",
    path: "/collaborators",
    dialogs: [
      { open: (p) => p.getByRole("button", { name: "Nuovo collaboratore" }).first().click(), dialog: "Nuovo collaboratore", submit: "Crea collaboratore" },
      {
        open: async (p) => {
          await p.getByRole("button", { name: /^Altre azioni per / }).first().click()
          await p.getByRole("menuitem", { name: "Modifica collaboratore" }).click()
        },
        dialog: "Modifica collaboratore",
      },
      {
        open: async (p) => {
          await p.getByRole("button", { name: /^Altre azioni per / }).first().click()
          await p.getByRole("menuitem", { name: "Elimina collaboratore" }).click()
        },
        dialog: "Elimina collaboratore",
        role: "alertdialog",
      },
    ],
  },
  {
    name: "Soluzioni",
    path: "/solutions",
    dialogs: [{ open: (p) => p.getByRole("button", { name: "Nuova soluzione" }).click(), dialog: "Nuova soluzione", submit: "Crea soluzione" }],
  },
  { name: "Ore", path: "/hours", dialogs: [] },
  // The floor dialog needs a company account: its wording is checked by plan-language.test.tsx.
  {
    name: "Proiezioni",
    path: "/projections",
    dialogs: [{ open: (p) => p.getByRole("button", { name: "Modifica piano" }).click(), dialog: "Modifica piano" }],
  },
  {
    name: "Scadenze",
    path: "/deadlines",
    dialogs: [{ open: (p) => p.getByRole("button", { name: "Nuova scadenza" }).click(), dialog: "Nuova scadenza", submit: "Aggiungi scadenza" }],
  },
  {
    name: "Attività",
    path: "/tasks",
    // The task form has no field errors: its Add stays disabled until the title is filled.
    dialogs: [
      { open: (p) => p.getByRole("button", { name: "Nuova attività" }).first().click(), dialog: "Nuova attività" },
      // The seeded task's card: its dialog is named by its title.
      { open: (p) => p.getByRole("button", { name: /^Richiamo fornitore/ }).click(), dialog: "Richiamo fornitore" },
    ],
  },
]

/** A solution's own page, reached from the list: the dialogs of its road, its journal and its details. */
const SOLUTION_DIALOGS: ScannedPage["dialogs"] = [
  { open: (p) => p.getByRole("button", { name: "Aggiungi passo" }).click(), dialog: "Aggiungi passo", submit: "Salva passo" },
  { open: (p) => p.getByRole("button", { name: /Passo 1:/ }).click(), dialog: "Modifica passo" },
  { open: (p) => p.getByRole("button", { name: "Registra lavoro" }).click(), dialog: "Registra lavoro" },
  { open: (p) => p.getByRole("button", { name: "Modifica dettagli" }).click(), dialog: "Modifica soluzione" },
  {
    open: async (p) => {
      await p.getByRole("button", { name: "Altre azioni" }).click()
      await p.getByRole("menuitem", { name: "Elimina soluzione" }).click()
    },
    dialog: "Elimina soluzione",
    role: "alertdialog",
  },
]

/** A client's own page, reached from the list: its dialogs are the contract's and the amendment's. */
const CLIENT_DIALOGS: ScannedPage["dialogs"] = [
  { open: (p) => p.getByRole("button", { name: "Nuovo contratto" }).first().click(), dialog: "Nuovo contratto", submit: "Crea contratto" },
  { open: (p) => p.getByRole("button", { name: "Aggiungi addendum" }).first().click(), dialog: "Aggiungi addendum" },
  { open: (p) => p.getByRole("button", { name: "Aggiungi attività" }).first().click(), dialog: "Nuova attività" },
]

/** A client with an hourly contract that has no name (so its rate label is shown), deals at each stage, an unpaid invoice and a meeting. */
async function seed(page: Page, o: { client: string; deals: [string, string, string, string, string]; more?: { person: string; solution: string; task: string; label: string } }) {
  await page.evaluate(
    async ({ client, deals, more, thisMonth, yesterday }) => {
      const backend = (window as MockWindow).__mockBackend
      if (!backend) throw new Error("window.__mockBackend is missing: the e2e server must run the mock backend")
      const user = await backend.auth.getCurrentUser()
      if (!user) throw new Error("not signed in")
      const c = await backend.db.createClient(user.id, { name: client, contactName: "Maria Rossi" })
      const contract = await backend.db.createEngagement(user.id, { clientId: c.id, name: null, unit: "hour", dailyRate: 500, vatApplicable: true, contractedDays: null, defaultDaysPerMonth: 5, startMonth: thisMonth })
      const deal = (title: string, stage: "lead" | "proposal" | "negotiation", probability: number, extra: Record<string, unknown> = {}) =>
        backend.db.createOpportunity(user.id, { clientId: c.id, title, stage, probability, dailyRate: 500, estimatedDaysPerMonth: 6, estimatedDurationMonths: 4, vatApplicable: true, ...extra })
      await deal(deals[0], "lead", 15, { nextActionDate: new Date(yesterday), nextActionNote: "Richiamare" })
      await deal(deals[1], "proposal", 40, { expectedStartMonth: thisMonth })
      await deal(deals[2], "negotiation", 70)
      const won = await deal(deals[3], "lead", 15)
      await backend.db.updateOpportunity(user.id, won.id, { stage: "won", probability: 100, closedAt: new Date(), engagementId: contract.id })
      const lost = await deal(deals[4], "lead", 15)
      await backend.db.updateOpportunity(user.id, lost.id, { stage: "lost", probability: 0, closedAt: new Date(), lostReason: "Team interno" })
      await backend.db.createInvoice(user.id, { clientId: c.id, number: "9/2026", yearMonth: thisMonth, amount: 1000, vat: 220, dueDate: new Date(yesterday) })
      await backend.db.createMeeting(user.id, { clientId: c.id, engagementId: null, date: thisMonth + "-01", time: null, health: "yellow", text: "Avvio" })
      if (!more) return
      await backend.db.createCollaborator(user.id, { name: more.person, type: "freelancer" })
      await backend.db.createTask(user.id, { clientId: c.id, engagementId: contract.id, title: more.task, dueDate: new Date(yesterday), labels: [more.label] })
      const step = { toMonth: null, goal: null, outcome: null, doneOn: null } as const
      await backend.db.createSolution(user.id, {
        clientId: c.id,
        engagementId: contract.id,
        name: more.solution,
        status: "building",
        target: "Un solo grafo",
        steps: [
          { ...step, title: "Prova di fattibilità", state: "done", fromMonth: thisMonth, paidBy: null, outcome: "Report inviato", doneOn: yesterday.slice(0, 10) },
          { ...step, title: "Versione pilota", state: "now", fromMonth: thisMonth, paidBy: { type: "contract", id: contract.id } },
          { ...step, title: "Estensione", state: "next", fromMonth: thisMonth, paidBy: { type: "opportunity", id: won.id } },
        ],
        entities: [{ name: "Prodotto", source: "SAP", notes: null }, { name: "Categoria", source: null, notes: null }],
        relations: [{ from: "Prodotto", to: "Categoria", type: "IN_CATEGORIA" }],
      })
    },
    { ...o, more: o.more ?? null, thisMonth, yesterday: yesterday.toISOString() },
  )
}

async function dialogOf(page: Page, name: string, role: "dialog" | "alertdialog" = "dialog"): Promise<Locator> {
  const dialog = page.getByRole(role, { name })
  await expect(dialog).toBeVisible()
  return dialog
}

test.describe("Italiano: Consulenza", () => {
  test("a client and then an opportunity are created in Italian", async ({ page, isMobile }) => {
    test.skip(!!isMobile, "The flow is checked on desktop")
    const client = uniqueName("Acme Srl")
    const title = uniqueName("Rinnovo retainer")
    await signIn(page)

    await navigateTo(page, "Clienti", "/clients")
    await expect(page.getByRole("heading", { level: 1, name: "Clienti" })).toBeVisible()
    await expect(page.getByRole("heading", { name: "ancora nessun cliente", exact: false })).toBeVisible()
    await page.getByRole("button", { name: "Nuovo cliente" }).click()
    const form = await dialogOf(page, "Nuovo cliente")
    await form.getByRole("button", { name: "Crea cliente" }).click()
    await expect(form.getByText("Il nome del cliente è obbligatorio")).toBeVisible()
    await form.getByLabel("Nome", { exact: true }).fill(client)
    await form.getByRole("button", { name: "Crea cliente" }).click()
    await expect(form).toBeHidden()
    await expect(page.getByRole("link", { name: client })).toBeVisible()
    await expect(page.getByText("Potenziale", { exact: true })).toBeVisible()

    await navigateTo(page, "Pipeline", "/pipeline")
    await expect(page.getByRole("heading", { level: 1, name: "Pipeline" })).toBeVisible()
    await page.getByRole("button", { name: "Nuova opportunità" }).click()
    const deal = await dialogOf(page, "Nuova opportunità")
    await deal.getByRole("combobox", { name: "Cliente" }).click()
    await page.getByRole("option", { name: client }).click()
    await deal.getByRole("button", { name: "Crea opportunità" }).click()
    await expect(deal.getByText("Il titolo è obbligatorio")).toBeVisible()
    await deal.getByLabel("Titolo").fill(title)
    await deal.getByRole("button", { name: "Crea opportunità" }).click()
    await expect(deal).toBeHidden()
    await expect(page.getByRole("button", { name: title, exact: true })).toBeVisible()
    await expect(page.getByRole("heading", { name: "Aperte" })).toBeVisible()
    await expect(page.getByText("1 trattativa · prima le più vicine alla firma")).toBeVisible()
  })

  test("the pages keep no English literal, with data and with their dialogs open", async ({ page, isMobile }) => {
    test.skip(!!isMobile, "The sidebar's links are checked on desktop")
    const client = uniqueName("Beta Srl")
    const deals = ["Previsioni", "Assistente", "Analisi", "Prodotto", "Magazzino"].map((d) => uniqueName(d)) as [string, string, string, string, string]
    // Longest first: a run holding the whole name loses it before a shorter one is taken out.
    const more = { person: uniqueName("Studio Verdi"), solution: uniqueName("Grafo prodotti"), task: uniqueName("Richiamo fornitore"), label: uniqueName("urgente") }
    const own = [...deals, ...Object.values(more), client, "Maria Rossi", "Richiamare", "Team interno", "Avvio", "Un solo grafo", "Prova di fattibilità", "Versione pilota", "Estensione", "Report inviato", "Prodotto", "Categoria", "SAP", "IN_CATEGORIA"].sort(
      (a, b) => b.length - a.length,
    )
    await signIn(page)
    await seed(page, { client, deals, more })

    for (const scanned of SCANNED) {
      await navigateTo(page, scanned.name, scanned.path)
      await expect(page.getByRole("heading", { level: 1, name: scanned.name })).toBeVisible()
      expect(await englishLeft(page, own), `${scanned.name}`).toEqual([])
      for (const d of scanned.dialogs) {
        await d.open(page)
        const dialog = await dialogOf(page, d.dialog, d.role)
        expect(await englishLeft(page, own), `${scanned.name}: ${d.dialog}`).toEqual([])
        if (d.submit) {
          await dialog.getByRole("button", { name: d.submit }).click()
          expect(await englishLeft(page, own), `${scanned.name}: ${d.dialog}, with its errors`).toEqual([])
        }
        await page.keyboard.press("Escape")
        await expect(dialog).toBeHidden()
      }
    }

    await navigateTo(page, "Soluzioni", "/solutions")
    await page.getByRole("link", { name: more.solution }).click()
    await expect(page.getByRole("heading", { level: 1, name: more.solution })).toBeVisible()
    expect(await englishLeft(page, own), "a solution's page").toEqual([])
    for (const tab of ["Entità", "Relazioni"]) {
      await page.getByRole("tab", { name: tab }).click()
      expect(await englishLeft(page, own), `a solution's page: ${tab}`).toEqual([])
    }
    for (const d of SOLUTION_DIALOGS) {
      await d.open(page)
      const dialog = await dialogOf(page, d.dialog, d.role)
      expect(await englishLeft(page, own), `a solution's page: ${d.dialog}`).toEqual([])
      if (d.submit) {
        await dialog.getByRole("button", { name: d.submit }).click()
        expect(await englishLeft(page, own), `a solution's page: ${d.dialog}, with its errors`).toEqual([])
      }
      await page.keyboard.press("Escape")
      await expect(dialog).toBeHidden()
    }

    await navigateTo(page, "Clienti", "/clients")
    await page.getByRole("link", { name: client }).click()
    await expect(page.getByRole("heading", { level: 1, name: client })).toBeVisible()
    expect(await englishLeft(page, own), "the client's page").toEqual([])
    for (const d of CLIENT_DIALOGS) {
      await d.open(page)
      const dialog = await dialogOf(page, d.dialog, d.role)
      expect(await englishLeft(page, own), `the client's page: ${d.dialog}`).toEqual([])
      if (d.submit) {
        await dialog.getByRole("button", { name: d.submit }).click()
        expect(await englishLeft(page, own), `the client's page: ${d.dialog}, with its errors`).toEqual([])
      }
      await page.keyboard.press("Escape")
      await expect(dialog).toBeHidden()
    }
  })

  test("a contract is created, amended and read in days and hours in Italian", async ({ page, isMobile }) => {
    test.skip(!!isMobile, "The flow is checked on desktop")
    const client = uniqueName("Gamma Srl")
    await signIn(page)
    await seed(page, { client, deals: ["a", "b", "c", "d", "e"].map((d) => uniqueName(d)) as [string, string, string, string, string] })
    await navigateTo(page, "Clienti", "/clients")
    await page.getByRole("link", { name: client }).click()
    await expect(page.getByRole("heading", { level: 1, name: client })).toBeVisible()

    await page.getByRole("button", { name: "Nuovo contratto" }).first().click()
    const form = await dialogOf(page, "Nuovo contratto")
    await form.getByLabel("Nome", { exact: true }).fill("Retainer")
    await form.getByLabel("Tariffa giornaliera").fill("0")
    await form.getByRole("button", { name: "Crea contratto" }).click()
    await expect(form.getByText("La tariffa deve essere maggiore di zero")).toBeVisible()
    await form.getByLabel("Tariffa giornaliera").fill("450")
    await form.getByRole("button", { name: "Crea contratto" }).click()
    await expect(form).toBeHidden()
    const card = page.getByRole("article", { name: "Retainer" })
    await expect(card.getByText("10 giorni/mese × 450 €")).toBeVisible()

    await card.getByRole("button", { name: "Aggiungi addendum" }).click()
    const amend = await dialogOf(page, "Aggiungi addendum")
    await expect(amend.getByText(/450[^/]*\/gg/).first()).toBeVisible()
    await amend.getByLabel("Nuova tariffa giornaliera").fill("500")
    await amend.getByRole("button", { name: /^Salva addendum|Salva e ricalcola$/ }).click()
    await expect(amend).toBeHidden()
  })
  test("hours are logged on Ore and a deadline is created in Italian", async ({ page, isMobile }) => {
    test.skip(!!isMobile, "The flow is checked on desktop")
    const client = uniqueName("Eta Srl")
    const title = uniqueName("Parcella commercialista")
    await signIn(page)
    await seed(page, { client, deals: ["a", "b", "c", "d", "e"].map((d) => uniqueName(d)) as [string, string, string, string, string] })

    await navigateTo(page, "Ore", "/hours")
    await expect(page.getByRole("heading", { level: 1, name: "Ore" })).toBeVisible()
    const week = page.getByRole("table", { name: /^Ore dal / })
    const row = week.getByRole("row").filter({ has: page.getByRole("rowheader", { name: new RegExp(client) }) })
    // The contract starts this month: in its first week the days of the month before are locked.
    const day = row.getByRole("textbox", { disabled: false }).first()
    await day.fill("8")
    await day.blur()
    await expect(row.getByRole("cell").last()).toContainText("8 h")

    await navigateTo(page, "Scadenze", "/deadlines")
    await page.getByRole("button", { name: "Nuova scadenza" }).click()
    const form = await dialogOf(page, "Nuova scadenza")
    await form.getByRole("button", { name: "Aggiungi scadenza" }).click()
    await expect(form.getByText("Il titolo è obbligatorio")).toBeVisible()
    await form.getByLabel("Cosa scade").fill(title)
    await form.getByRole("button", { name: "Aggiungi scadenza" }).click()
    await expect(form).toBeHidden()
    await expect(page.getByRole("button", { name: title })).toBeVisible()
  })

  test("a deadline row's Segna come pagata button sits beside its amount, not over it", async ({ page, isMobile }) => {
    test.skip(!!isMobile, "The phone's action is an icon")
    await signIn(page)
    await seed(page, { client: uniqueName("Theta Srl"), deals: ["a", "b", "c", "d", "e"].map((d) => uniqueName(d)) as [string, string, string, string, string] })
    await navigateTo(page, "Scadenze", "/deadlines")
    const row = page.getByRole("listitem").filter({ has: page.getByRole("button", { name: "Segna come pagata" }) }).first()
    const button = await row.getByRole("button", { name: "Segna come pagata" }).boundingBox()
    const amount = await row.getByText(/1\.220,00/).boundingBox()
    expect(button && amount).toBeTruthy()
    expect(button!.x).toBeGreaterThanOrEqual(amount!.x + amount!.width)
  })

  test("a task is created from the client page and moved across the board, and a step joins a solution, in Italian", async ({ page, isMobile }) => {
    test.skip(!!isMobile, "The flow is checked on desktop")
    const client = uniqueName("Delta Srl")
    const task = uniqueName("Richiamo")
    const solution = uniqueName("Grafo")
    const more = { person: uniqueName("Studio"), solution, task: uniqueName("Altra"), label: uniqueName("etichetta") }
    await signIn(page)
    await seed(page, { client, deals: ["a", "b", "c", "d", "e"].map((d) => uniqueName(d)) as [string, string, string, string, string], more })
    await navigateTo(page, "Clienti", "/clients")
    await page.getByRole("link", { name: client }).click()
    await expect(page.getByRole("heading", { level: 1, name: client })).toBeVisible()

    await page.getByRole("button", { name: "Aggiungi attività" }).first().click()
    const form = await dialogOf(page, "Nuova attività")
    await expect(form.getByRole("button", { name: "Aggiungi attività" })).toBeDisabled()
    await form.getByLabel("Titolo").fill(task)
    await form.getByRole("button", { name: "Aggiungi attività" }).click()
    await expect(form).toBeHidden()

    await navigateTo(page, "Attività", "/tasks")
    await expect(page.getByRole("heading", { level: 1, name: "Attività" })).toBeVisible()
    const todo = page.getByRole("region", { name: "Da fare" })
    await expect(todo.getByRole("button", { name: task, exact: true })).toBeVisible()
    await page.getByRole("button", { name: `Sposta attività: ${task}` }).click()
    await page.getByRole("menuitemradio", { name: "In corso" }).click()
    await expect(page.getByRole("region", { name: "In corso" }).getByRole("button", { name: task, exact: true })).toBeVisible()
    await expect(todo.getByRole("button", { name: task, exact: true })).toBeHidden()

    await navigateTo(page, "Soluzioni", "/solutions")
    await page.getByRole("link", { name: solution }).click()
    await expect(page.getByRole("heading", { level: 1, name: solution })).toBeVisible()
    await page.getByRole("button", { name: "Aggiungi passo" }).click()
    const step = await dialogOf(page, "Aggiungi passo")
    await step.getByRole("button", { name: "Salva passo" }).click()
    await expect(step.getByText("Dai un nome al passo")).toBeVisible()
    await step.getByLabel("Titolo").fill("Consegna finale")
    await step.getByRole("button", { name: "Salva passo" }).click()
    await expect(step).toBeHidden()
    await expect(page.getByRole("button", { name: /Passo 4: Consegna finale/ })).toBeVisible()
  })
})
