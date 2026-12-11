import { fireEvent, render, screen, waitFor } from "@testing-library/react"
import { renderToString } from "react-dom/server"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { LocaleProvider } from "@/components/locale-provider"
import { useSettingsStore } from "@/stores/settings-store"

import { refusalOf, UploadFile } from "../upload-file"

import type { UploadPageState } from "@/lib/upload-page"

const MB = 1024 * 1024
const TOKEN = "A".repeat(43)
const ready: Extract<UploadPageState, { state: "ready" }> = {
  state: "ready", target: "cost", label: "Office Chair", amount: 123.4, vat: 27.15, date: "2026-11-20T00:00:00.000Z",
  name: "IT01_0003.pdf", kind: "pdf", maxBytes: 10 * MB, declaredSize: null, received: false, minutesLeft: 14,
}

/** Stands in for XMLHttpRequest: records each request, and lets a test finish it. */
const requests: FakeXhr[] = []
class FakeXhr {
  method = ""
  url = ""
  status = 0
  body: unknown = null
  upload: { onprogress: ((e: { loaded: number; total: number; lengthComputable: boolean }) => void) | null } = { onprogress: null }
  onload: (() => void) | null = null
  onerror: (() => void) | null = null
  constructor() { requests.push(this) }
  open(method: string, url: string) { this.method = method; this.url = url }
  send(body: unknown) { this.body = body }
}

beforeEach(() => vi.stubGlobal("XMLHttpRequest", FakeXhr))
afterEach(() => {
  requests.length = 0
  vi.unstubAllGlobals()
  useSettingsStore.setState({ language: "en" })
})

const pick = (name: string, size: number) => {
  const file = new File(["x"], name, { type: "application/octet-stream" })
  Object.defineProperty(file, "size", { value: size })
  fireEvent.change(screen.getByLabelText("File"), { target: { files: [file] } })
}

describe("refusalOf", () => {
  it.each([
    ["a file over the limit", "a.pdf", 11 * MB, "pdf", "size"],
    ["an empty file", "a.pdf", 0, "pdf", "empty"],
    ["a file smaller than the declared size", "a.pdf", 99, "pdf", "declared"],
    ["a file of the declared size", "a.pdf", 100, "pdf", null],
    ["a file exactly at the limit", "a.pdf", 10 * MB, "pdf", null],
    ["an XML picked for a PDF link", "a.xml", 10, "pdf", "mismatch"],
    ["a signed XML picked for an XML link", "a.xml.p7m", 10, "xml", "mismatch"],
    ["an extension the app does not take", "a.docx", 10, "pdf", "type"],
    ["the expected kind, in capitals", "A.PDF", 10, "pdf", null],
  ] as const)("%s", (_label, name, size, kind, expected) => {
    expect(refusalOf({ name, size }, { kind, maxBytes: 10 * MB, declaredSize: _label.includes("declared") ? 100 : null })).toBe(expected)
  })
})

describe("the upload page", () => {
  it("shows what the file is for, with the picker and Upload disabled", () => {
    render(<UploadFile token={TOKEN} view={ready} />)
    expect(screen.getByRole("heading", { level: 1, name: "Upload the File" })).toBeInTheDocument()
    expect(screen.getByText("Office Chair")).toBeInTheDocument()
    // The amount as the Costs table shows it: net, to the cent, plus VAT.
    expect(screen.getByText("Office Chair").nextElementSibling?.textContent).toMatch(/^€123\.40 \+ VAT €27\.15( · .+)?$/)
    expect(screen.getByText("IT01_0003.pdf")).toBeInTheDocument()
    expect(screen.getByText("Choose a file or drop it here")).toBeInTheDocument()
    expect(screen.getByText("The link expires in 14 minutes and takes one file.")).toBeInTheDocument()
    expect(screen.getByRole("button", { name: "Upload" })).toBeDisabled()
  })

  it.each([
    ["too big", "a.pdf", 11 * MB, "a.pdf is over the 10 MB limit."],
    ["empty", "a.pdf", 0, "a.pdf is empty."],
    ["of another extension", "a.xml", 10, "The link is for IT01_0003.pdf: choose a file ending in .pdf."],
    ["of no extension the app takes", "a.docx", 10, "The link is for IT01_0003.pdf: choose a file ending in .pdf."],
  ])("refuses a file that is %s before sending anything", (_label, name, size, message) => {
    render(<UploadFile token={TOKEN} view={ready} />)
    pick(name, size)
    expect(screen.getByRole("alert")).toHaveTextContent(message)
    expect(screen.getByRole("button", { name: "Choose Another File" })).toBeInTheDocument()
    expect(screen.queryByRole("button", { name: "Upload" })).toBeNull()
  })

  it("sends the file with a PUT, shows the progress, then says it arrived and what to tell Claude", async () => {
    const copy = vi.fn().mockResolvedValue(undefined)
    vi.stubGlobal("navigator", { clipboard: { writeText: copy } })
    render(<UploadFile token={TOKEN} view={ready} />)
    pick("EU-1234.pdf", 2 * MB)
    expect(screen.getByText("EU-1234.pdf")).toBeInTheDocument()
    fireEvent.click(screen.getByRole("button", { name: "Upload" }))
    expect(requests).toHaveLength(1)
    expect(requests[0]).toMatchObject({ method: "PUT", url: `/api/uploads/${TOKEN}` })
    requests[0].upload.onprogress?.({ loaded: MB, total: 2 * MB, lengthComputable: true })
    expect(await screen.findByRole("progressbar")).toHaveAttribute("aria-valuenow", "50")
    expect(screen.getByText("Sending 1 MB of 2 MB")).toBeInTheDocument()
    requests[0].status = 201
    requests[0].onload?.()
    expect(await screen.findByText("Arrived")).toBeInTheDocument()
    expect(screen.getByText(/Write .done. to Claude/)).toBeInTheDocument()
    fireEvent.click(screen.getByRole("button", { name: "Copy" }))
    await waitFor(() => expect(copy).toHaveBeenCalledWith("done"))
  })

  it.each([400, 404, 409, 410, 413, 500])("a %i answer means the link is no longer valid", async (status) => {
    render(<UploadFile token={TOKEN} view={ready} />)
    pick("a.pdf", 10)
    fireEvent.click(screen.getByRole("button", { name: "Upload" }))
    requests[0].status = status
    requests[0].onload?.()
    expect(await screen.findByText("Ask Claude for a new link.", { exact: false })).toBeInTheDocument()
    expect(screen.queryByLabelText("File")).toBeNull()
  })

  it("a network failure or a gateway error lets the owner choose the file again", async () => {
    render(<UploadFile token={TOKEN} view={ready} />)
    pick("a.pdf", 10)
    fireEvent.click(screen.getByRole("button", { name: "Upload" }))
    requests[0].status = 502
    requests[0].onload?.()
    expect(await screen.findByRole("alert")).toHaveTextContent("Choose the file again")
  })

  it("a link already used shows the file arrived, not an invalid link", () => {
    render(<UploadFile token={TOKEN} view={{ ...ready, received: true }} />)
    expect(screen.getByText("Arrived")).toBeInTheDocument()
    expect(screen.getByText(/Write .done. to Claude/)).toBeInTheDocument()
  })

  it("names only the link's kind, in the lead and in the picker", () => {
    render(<UploadFile token={TOKEN} view={{ ...ready, kind: "p7m", name: "a.xml.p7m" }} />)
    expect(screen.getByText("The file goes on the row below: a .xml.p7m file, up to 10 MB.")).toBeInTheDocument()
    expect(screen.getByLabelText("File")).toHaveAttribute("accept", ".p7m")
    expect(screen.getByLabelText("File")).toHaveAttribute("tabindex", "-1")
  })

  it("leaves the cost's day to the browser: the server markup has none", () => {
    expect(renderToString(<UploadFile token={TOKEN} view={ready} />)).not.toContain("2026")
  })

  it("tells Claude what to write in Italian too", async () => {
    useSettingsStore.setState({ language: "it" })
    render(<LocaleProvider><UploadFile token={TOKEN} view={{ ...ready, received: true }} /></LocaleProvider>)
    expect(await screen.findByRole("heading", { level: 1, name: "Carica il file" })).toBeInTheDocument()
    expect(screen.getByText("Scrivi «fatto» a Claude")).toBeInTheDocument()
  })

  it("an expired, used or unknown link shows no picker", () => {
    render(<UploadFile token={TOKEN} view={{ state: "invalid" }} />)
    expect(screen.getByRole("heading", { level: 1, name: "Link No Longer Valid" })).toBeInTheDocument()
    expect(screen.getByText("Ask Claude for a new link.", { exact: false })).toBeInTheDocument()
    expect(screen.queryByLabelText("File")).toBeNull()
    expect(screen.queryByRole("button", { name: "Upload" })).toBeNull()
    // The note about "this row" has no row to speak of here.
    expect(screen.queryByText(/needs no sign-in/)).toBeNull()
  })

  it("a cost with no VAT shows its amount alone", () => {
    render(<UploadFile token={TOKEN} view={{ ...ready, vat: 0 }} />)
    expect(screen.getByText("Office Chair").nextElementSibling?.textContent).toMatch(/^€123\.40( · .+)?$/)
  })
})
