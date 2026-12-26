import { fireEvent, render, screen } from "@testing-library/react"
import { afterEach, describe, expect, it, vi } from "vitest"

import { ClientLink, ContractLink } from "../entity-link"
import { useLeaveGuard } from "../use-leave-guard"

const off = vi.hoisted(() => new Set<string>())
vi.mock("@/modules", async (actual) => ({
  ...(await actual<Record<string, unknown>>()),
  isModuleOn: (id: string) => !off.has(id),
}))
afterEach(() => off.clear())

const KINDS = [
  { kind: "contract", Link: ContractLink, href: "/contracts/e1" },
  { kind: "client", Link: ClientLink, href: "/clients/e1" },
]

describe.each(KINDS)("$kind link", ({ Link, href }) => {
  it("goes to its page, named by the text, with nothing interactive inside", () => {
    render(<Link id="e1">Product Graph</Link>)
    const link = screen.getByRole("link", { name: "Product Graph" })
    expect(link).toHaveAttribute("href", href)
    expect(link.querySelector("a, button")).toBeNull()
  })

  it("in a clickable row, a click or Enter on it does not open the row, and cmd-click stays the browser's", () => {
    const open = vi.fn()
    render(
      <div onClick={open} onKeyDown={open}>
        <Link id="e1">Product Graph</Link>
      </div>,
    )
    const link = screen.getByRole("link")
    // true: the default was not prevented, so the browser opens its new tab.
    expect(fireEvent.click(link, { metaKey: true })).toBe(true)
    fireEvent.keyDown(link, { key: "Enter" })
    expect(open).not.toHaveBeenCalled()
  })

  it.each([
    ["with no record to open", undefined, []],
    ["with Consulting off", "e1", ["consulting"]],
  ])("is plain text %s", (_case, id, modules) => {
    modules.forEach((m) => off.add(m))
    render(<Link id={id}>Product Graph</Link>)
    expect(screen.getByText("Product Graph").tagName).toBe("SPAN")
    expect(screen.queryByRole("link")).toBeNull()
  })
})

/** A dirty page with a dirty dialog on it, as a solution page under an edited task. */
function Nested() {
  const page = useLeaveGuard(true)
  const dialog = useLeaveGuard(true)
  return (
    <div onClickCapture={page.onClickCapture}>
      <div onClickCapture={dialog.onClickCapture}>
        <ClientLink id="c1">Lumen Srl</ClientLink>
        {dialog.ask}
      </div>
      {page.ask}
    </div>
  )
}

it.each([
  ["Discard Changes", 1],
  ["Keep Editing", 0],
])("under two dirty guards a name asks once: %s", (answer, follows) => {
  render(<Nested />)
  const link = screen.getByRole("link", { name: "Lumen Srl" })
  // Heard only by a click both guards let through.
  const followed = vi.fn()
  link.addEventListener("click", followed)
  fireEvent.click(link)
  fireEvent.click(screen.getByRole("button", { name: answer }))
  expect(followed).toHaveBeenCalledTimes(follows)
  expect(screen.queryByRole("alertdialog")).toBeNull()
})
