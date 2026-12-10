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
]

/** A client's own page, reached from the list: its dialogs are the contract's and the amendment's. */
const CLIENT_DIALOGS: ScannedPage["dialogs"] = [
  { open: (p) => p.getByRole("button", { name: "Nuovo contratto" }).first().click(), dialog: "Nuovo contratto", submit: "Crea contratto" },
  { open: (p) => p.getByRole("button", { name: "Integra contratto" }).first().click(), dialog: "Integra contratto" },
  // "Nuova attività" (the task form) joins this list with the Tasks sweep, slice 3 of #93.
]

/** A client with an hourly contract that has no name (so its rate label is shown), deals at each stage, an unpaid invoice and a meeting. */
async function seed(page: Page, o: { client: string; deals: [string, string, string, string, string] }) {
  await page.evaluate(
    async ({ client, deals, thisMonth, yesterday }) => {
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
    },
    { ...o, thisMonth, yesterday: yesterday.toISOString() },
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
    const own = [...deals, client, "Maria Rossi", "Richiamare", "Team interno", "Avvio"].sort((a, b) => b.length - a.length)
    await signIn(page)
    await seed(page, { client, deals })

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

    await card.getByRole("button", { name: "Integra contratto" }).click()
    const amend = await dialogOf(page, "Integra contratto")
    await expect(amend.getByText(/450[^/]*\/gg/).first()).toBeVisible()
    await amend.getByLabel("Nuova tariffa giornaliera").fill("500")
    await amend.getByRole("button", { name: /^Salva appendice|Salva e ricalcola$/ }).click()
    await expect(amend).toBeHidden()
  })
})
