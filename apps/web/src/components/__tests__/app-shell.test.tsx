import { act, fireEvent, render, screen, within } from "@testing-library/react"
import { afterEach, describe, expect, it, vi } from "vitest"

import { visibleNavGroups } from "@/lib/nav"

const route = vi.hoisted(() => ({ path: "/settings", oneGroup: false, query: "" }))
// groupOf reads the real table; only what the components render is cut to one group.
vi.mock("@/lib/nav", async (importOriginal) => {
  const nav = await importOriginal<typeof Nav>()
  return { ...nav, visibleNavGroups: () => (route.oneGroup ? nav.visibleNavGroups().slice(0, 1) : nav.visibleNavGroups()) }
})
vi.mock("next/navigation", () => ({ usePathname: () => route.path, useSearchParams: () => new URLSearchParams(route.query) }))
vi.mock("@/hooks/use-auth", () => ({
  useAuth: () => ({
    user: { id: "u1", email: "marta@nordwind.example", displayName: "Marta Keller", photoURL: null },
    loading: false,
    signOut: vi.fn(),
  }),
}))

import { AppMain } from "../app-main"
import { AppSidebar } from "../app-sidebar"
import { MobileNav } from "../mobile-nav"

import type * as Nav from "@/lib/nav"

// Whatever the deployment shows first (Pipeline unless a module is switched off).
const first = visibleNavGroups()[0].items[0]
// Group names and pages come from the table, so the suite holds with a module switched off.
const [g1, g2] = visibleNavGroups()
const [a1, a2] = [g1.items[0], g1.items.at(-1)!]
const [b1, b2] = g2 ? [g2.items[0], g2.items.at(-1)!] : [a1, a2]
const itTwo = it.skipIf(!g2)
const scroller = (el: HTMLElement) => el.closest(".overflow-y-auto")

afterEach(() => {
  route.path = "/settings"
  route.oneGroup = false
})

const heading = (name: string) => screen.getByRole("button", { name })
const has = (name: string) => screen.queryByRole("link", { name }) !== null

describe("the sidebar", () => {
  it("pins Settings and the user below the links that scroll", () => {
    render(<AppSidebar />)
    const nav = screen.getByRole("navigation", { name: "Main" })
    const links = scroller(within(nav).getByRole("link", { name: first.label }))!
    expect(links).not.toBeNull()
    expect(links).not.toContainElement(within(nav).getByRole("link", { name: "Settings" }))
    expect(links).not.toContainElement(screen.getByRole("button", { name: /Marta Keller/ }))
  })

  it("labels each group and marks the current page, a nested route too", () => {
    render(<AppSidebar />)
    for (const group of visibleNavGroups()) expect(screen.getByText(group.label)).toBeInTheDocument()
    expect(screen.getByRole("link", { name: "Settings" })).toHaveAttribute("aria-current", "page")
    expect(screen.getByRole("link", { name: first.label })).not.toHaveAttribute("aria-current")
  })

  it("keeps the current link's tone under the pointer", () => {
    render(<AppSidebar />)
    expect(screen.getByRole("link", { name: "Settings" })).toHaveClass("hover:bg-area-soft", "hover:text-area-ink")
    expect(screen.getByRole("link", { name: first.label })).not.toHaveClass("hover:bg-area-soft")
  })

  it("gives each group its plugin's area, the colour of its heading and current link", () => {
    render(<AppSidebar />)
    for (const group of visibleNavGroups()) {
      expect(screen.getByText(group.label).closest("[data-area]")).toHaveAttribute("data-area", group.module)
    }
  })

  it("marks the section of a detail page", () => {
    route.path = `${first.href}/a1`
    render(<AppSidebar />)
    expect(screen.getByRole("link", { name: first.label })).toHaveAttribute("aria-current", "page")
  })

  it("keeps Settings, the user and the toggle named when collapsed to icons", () => {
    render(<AppSidebar />)
    fireEvent.click(screen.getByRole("button", { name: "Collapse sidebar" }))
    expect(screen.getByRole("link", { name: "Settings" })).toBeInTheDocument()
    expect(screen.getByText("Alter Ego")).toHaveClass("sr-only")
    expect(screen.getByRole("button", { name: "Expand sidebar" })).toBeInTheDocument()
    // The user menu keeps its name, not just the initials on the avatar.
    expect(screen.getByRole("button", { name: /Marta Keller/ })).toBeInTheDocument()
  })

  it("leaves room above the first link for its focus ring, which the scroller would clip", () => {
    render(<AppSidebar />)
    fireEvent.click(screen.getByRole("button", { name: "Collapse sidebar" }))
    const rail = screen.getByRole("navigation", { name: "Main" })
    expect(scroller(rail.querySelector<HTMLElement>("a, button")!)).toHaveClass("pt-0.5")
  })
})

describe.each([
  ["the sidebar", () => <AppSidebar />, () => {}],
  [
    "the phone's nav sheet",
    () => <MobileNav />,
    () => fireEvent.click(screen.getByRole("button", { name: "Open navigation" })),
  ],
])("the groups of %s", (_name, ui, open) => {
  const show = () => {
    const view = render(ui())
    open()
    return view
  }

  itTwo("opens only the group of the current page, the other one a closed heading", () => {
    route.path = `${a1.href}/abc`
    show()
    expect(heading(g1.label)).toHaveAttribute("aria-expanded", "true")
    expect(heading(g2.label)).toHaveAttribute("aria-expanded", "false")
    expect([has(a1.label), has(a2.label), has(b1.label), has(b2.label)]).toEqual([true, true, false, false])
  })

  itTwo("opens a heading in place and closes the group that was open", () => {
    route.path = a1.href
    show()
    fireEvent.click(heading(g2.label))
    expect(heading(g2.label)).toHaveAttribute("aria-expanded", "true")
    expect(heading(g1.label)).toHaveAttribute("aria-expanded", "false")
    expect([has(b1.label), has(b2.label), has(a1.label)]).toEqual([true, true, false])
  })

  itTwo("closes the open group when its own heading is pressed", () => {
    route.path = a1.href
    show()
    fireEvent.click(heading(g1.label))
    expect([heading(g1.label), heading(g2.label)].map((b) => b.getAttribute("aria-expanded"))).toEqual(["false", "false"])
  })

  itTwo("goes back to the page's group when the page changes", () => {
    route.path = a1.href
    const { rerender } = show()
    fireEvent.click(heading(g2.label))
    route.path = a2.href
    rerender(ui())
    expect(heading(g1.label)).toHaveAttribute("aria-expanded", "true")
    route.path = b1.href
    rerender(ui())
    expect(heading(g2.label)).toHaveAttribute("aria-expanded", "true")
  })

  itTwo("reopens the page's own group when you come back to the page where a heading was pressed", () => {
    route.path = a1.href
    const { rerender } = show()
    fireEvent.click(heading(g2.label))
    route.path = b1.href
    rerender(ui())
    route.path = a1.href
    rerender(ui())
    expect([heading(g1.label), heading(g2.label)].map((b) => b.getAttribute("aria-expanded"))).toEqual(["true", "false"])
  })

  itTwo("keeps the group you came from open on Settings, and the first one on a fresh load", () => {
    route.path = b1.href
    const { rerender, unmount } = show()
    route.path = "/settings"
    rerender(ui())
    expect(heading(g2.label)).toHaveAttribute("aria-expanded", "true")
    unmount()
    show()
    expect(heading(g1.label)).toHaveAttribute("aria-expanded", "true")
  })

  it("leaves the plain label and no button when one group is left", () => {
    route.oneGroup = true
    show()
    expect(screen.getByText(g1.label)).toBeInTheDocument()
    expect(screen.queryByRole("button", { name: g1.label })).toBeNull()
    expect(has(a1.label)).toBe(true)
  })
})

const collapse = () => fireEvent.click(screen.getByRole("button", { name: "Collapse sidebar" }))
const openMenu = (name: string) => fireEvent.pointerDown(screen.getByRole("button", { name }), { button: 0, ctrlKey: false })
const many = visibleNavGroups().filter((g) => g.items.length > 1)
const single = visibleNavGroups().filter((g) => g.items.length === 1)

describe("the collapsed sidebar", () => {
  itTwo("holds one control per area and no page links, Settings apart", () => {
    route.path = a1.href
    render(<AppSidebar />)
    collapse()
    const nav = screen.getByRole("navigation", { name: "Main" })
    const names = within(nav).getAllByRole("link").map((l) => l.textContent)
    expect(within(nav).getAllByRole("button").map((b) => b.getAttribute("aria-label"))).toEqual(many.map((g) => g.label))
    expect(names).toEqual([...single.map((g) => g.label), "Settings"])
  })

  itTwo("marks the current page's area with its soft tone, the others not", () => {
    route.path = a1.href
    render(<AppSidebar />)
    collapse()
    expect(screen.getByRole("button", { name: g1.label })).toHaveClass("bg-area-soft", "text-area-ink")
    expect(screen.getByRole("button", { name: g2.label })).not.toHaveClass("bg-area-soft")
  })

  it.skipIf(!g2 || many.length === 0)("opens an area's menu on a click: the eyebrow, then its pages in order, the current one marked; Esc closes it", () => {
    const g = many[0]
    route.path = g.items[1].href
    render(<AppSidebar />)
    collapse()
    openMenu(g.label)
    const menu = screen.getByRole("menu")
    expect(within(menu).getByText(g.label)).toBeInTheDocument()
    const links = within(menu).getAllByRole("menuitem")
    expect(links.map((l) => l.textContent)).toEqual(g.items.map((i) => i.label))
    expect(links.map((l) => l.getAttribute("aria-current"))).toEqual(g.items.map((_, i) => (i === 1 ? "page" : null)))
    // The current page's icon takes the link's tone and links show a hand, whatever the menu kit sets.
    expect(links[1]).toHaveClass("[&>svg]:text-current", "cursor-pointer")
    fireEvent.keyDown(menu, { key: "Escape" })
    expect(screen.queryByRole("menu")).toBeNull()
    // Focus returns to the button: no tooltip may open beside the rail over the page.
    expect(screen.queryByRole("tooltip")).toBeNull()
  })

  it.skipIf(!g2 || many.length === 0)("opens no tooltip when a page is picked from an area's menu", () => {
    const g = many[0]
    route.path = "/settings"
    render(<AppSidebar />)
    collapse()
    openMenu(g.label)
    fireEvent.click(within(screen.getByRole("menu")).getAllByRole("menuitem")[0])
    expect(screen.queryByRole("tooltip")).toBeNull()
    // The menu hands focus back to the button, which is what used to open the tooltip.
    fireEvent.pointerUp(document)
    const button = screen.getByRole("button", { name: g.label })
    act(() => {
      button.blur()
      button.focus()
    })
    expect(screen.queryByRole("tooltip")).toBeNull()
  })

  it.skipIf(single.length === 0)("links a one-page area straight to its page, with no menu", () => {
    render(<AppSidebar />)
    collapse()
    const g = single[0]
    expect(screen.getByRole("link", { name: g.items[0].label })).toHaveAttribute("href", g.items[0].href)
    expect(screen.queryByRole("button", { name: g.label })).toBeNull()
  })

  it.skipIf(!g2 || single.length === 0)("gives a one-page area's icon its area colour, the soft tone on its page", () => {
    const g = single[0]
    const { unmount } = render(<AppSidebar />)
    collapse()
    expect(screen.getByRole("link", { name: g.items[0].label })).toHaveClass("text-area")
    unmount()
    route.path = g.items[0].href
    render(<AppSidebar />)
    collapse()
    expect(screen.getByRole("link", { name: g.items[0].label })).toHaveClass("bg-area-soft", "text-area-ink")
  })

  it("keeps its page icons when one area is left", () => {
    route.oneGroup = true
    render(<AppSidebar />)
    collapse()
    expect(screen.queryByRole("button", { name: g1.label })).toBeNull()
    expect(screen.getAllByRole("link").map((l) => l.textContent)).toEqual([...g1.items.map((i) => i.label), "Settings"])
  })
})

describe("the phone's top bar and nav sheet", () => {
  it("shows the brand, and keeps Settings and Sign out on screen below the links", () => {
    render(<MobileNav />)
    expect(screen.getByText("Alter Ego")).not.toHaveClass("sr-only")
    fireEvent.click(screen.getByRole("button", { name: "Open navigation" }))
    const sheet = screen.getByRole("dialog", { name: "Alter Ego" })
    const links = scroller(within(sheet).getByRole("link", { name: first.label }))!
    expect(links).not.toBeNull()
    expect(links).not.toContainElement(within(sheet).getByRole("link", { name: "Settings" }))
    expect(links).not.toContainElement(within(sheet).getByRole("button", { name: "Sign out" }))
    expect(within(sheet).getByRole("link", { name: "Settings" })).toHaveAttribute("aria-current", "page")
  })
})

describe("the page column", () => {
  it.each([
    ["/cash-book", "accounting", '"Accounting"'],
    ["/clients/abc", "consulting", '"Consulting"'],
    ["/rent", "rent", '"Rent"'],
  ])("%s is in the %s area, which the page header prints as its label", (path, area, label) => {
    route.path = path
    render(<AppMain>content</AppMain>)
    const main = screen.getByRole("main")
    expect(main).toHaveAttribute("data-area", area)
    expect(main.style.getPropertyValue("--area-label")).toBe(label)
  })

  it.each([
    ["/rent", "rent"],
    ["/settings", undefined],
  ])("%s puts its area on <html>, so a portalled dialog wears it too", (path, area) => {
    route.path = path
    const { unmount } = render(<AppMain>content</AppMain>)
    expect(document.documentElement.dataset.area).toBe(area)
    expect(document.documentElement.hasAttribute("data-take-area")).toBe(area !== undefined)
    unmount()
    expect(document.documentElement.hasAttribute("data-area")).toBe(false)
  })

  it.each([
    ["/solutions/s1", "present=1", "1"],
    ["/solutions/s1", "", undefined],
    ["/clients/c1", "present=1", undefined],
  ])("%s?%s tells the page kit it is presenting: %s", (path, query, flag) => {
    route.path = path
    route.query = query
    const { unmount } = render(<AppMain>content</AppMain>)
    expect(document.documentElement.dataset.present).toBe(flag)
    unmount()
    expect(document.documentElement.hasAttribute("data-present")).toBe(false)
    route.query = ""
  })

  it("leaves Settings in no area: the indigo primary and no label", () => {
    route.path = "/settings"
    render(<AppMain>content</AppMain>)
    const main = screen.getByRole("main")
    expect(main).not.toHaveAttribute("data-area")
    expect(main.style.getPropertyValue("--area-label")).toBe("")
  })
})

// A plain <a href="#x"> leaves a history entry with no state, and Next ignores Back to such an entry.
it("gives a section link's history entry a state, and leaves one that has its own", () => {
  window.history.replaceState(null, "", "/contracts/c1#solution")
  const write = vi.spyOn(window.history, "replaceState")
  const view = render(<AppMain>x</AppMain>)
  window.dispatchEvent(new Event("hashchange"))
  expect(write.mock.calls).toEqual([[null, "", window.location.href]])
  write.mockClear()
  window.history.pushState({ __NA: true }, "", "/contracts/c1#terms")
  window.dispatchEvent(new Event("hashchange"))
  view.unmount()
  window.history.pushState(null, "", "/contracts/c1#day")
  window.dispatchEvent(new Event("hashchange"))
  expect(write).not.toHaveBeenCalled()
  write.mockRestore()
  window.history.replaceState(null, "", "/")
})

// Two quick jumps: Next writes the first entry's state only when React commits, so the handler hands it the state of
// the entry being left, at once. Without it that entry stayed blank, and Back to it reloaded the whole page.
it("gives a section link's entry the state of the page it was followed on, at once", () => {
  const original = window.history.replaceState.bind(window.history)
  original({ __NA: true, tree: "contract" }, "", "/contracts/c1")
  // As under Next: a state with __NA is kept as it is, any other write gets the current one's.
  const write = vi.spyOn(window.history, "replaceState").mockImplementation((data, unused, url) => {
    const current = window.history.state
    original(data?.__NA ? data : current?.__NA ? { __NA: true, tree: current.tree } : {}, unused, url)
  })
  const view = render(
    <AppMain>
      <a href="#terms" onClick={(e) => e.preventDefault()}>Terms</a>
    </AppMain>
  )
  const jump = (url: string) => {
    fireEvent.click(view.getByRole("link", { name: "Terms" }))
    window.history.pushState(null, "", url)
    window.dispatchEvent(new Event("hashchange"))
  }
  jump("/contracts/c1#terms")
  expect(window.history.state).toEqual({ __NA: true, tree: "contract" })
  // The state of one page is never written on another's entry.
  fireEvent.click(view.getByRole("link", { name: "Terms" }))
  window.history.pushState(null, "", "/clients/c2#terms")
  window.dispatchEvent(new Event("hashchange"))
  expect(window.history.state).toEqual({})
  view.unmount()
  write.mockRestore()
  window.history.replaceState(null, "", "/")
})
