import { fireEvent, render, screen, waitFor } from "@testing-library/react"
import { NextIntlClientProvider } from "next-intl"
import { describe, expect, it, vi } from "vitest"

import english from "../../../messages/en.json"
import italian from "../../../messages/it.json"
import { DataExportSection } from "../data-export-section"

const toast = vi.hoisted(() => vi.fn())
vi.mock("@alter-ego/ui/use-toast", () => ({ useToast: () => ({ toast }) }))
vi.mock("../../../host", async (actual) => ({ ...(await actual<object>()), getBackend: () => ({ db: {} }), useAuth: () => ({ user: { id: "u1" } }) }))
vi.mock("../../../lib/full-export", () => ({ fetchFullExport: async () => ({}), downloadJson: () => {}, fullExportFileName: () => "x.json" }))

describe("DataExportSection", () => {
  // The file holds personal finance only: neither the button nor the toast may promise everything.
  it.each([
    ["en", english, "Export Personal Finance Data (JSON)", "Your personal finance data was saved as JSON."],
    ["it", italian, "Esporta i dati di finanza personale (JSON)", "I tuoi dati di finanza personale sono stati salvati in JSON."],
  ])("says what it exports (%s)", async (locale, messages, button, saved) => {
    render(
      <NextIntlClientProvider locale={locale} messages={messages}>
        <DataExportSection />
      </NextIntlClientProvider>,
    )
    fireEvent.click(screen.getByRole("button", { name: button }))
    await waitFor(() => expect(toast).toHaveBeenCalledWith(expect.objectContaining({ description: saved })))
  })
})
