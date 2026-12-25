import { act, fireEvent, render, screen, waitFor } from "@testing-library/react"
import * as React from "react"
import { describe, expect, it, vi } from "vitest"

import { AlertDialog, AlertDialogCancel, AlertDialogContent, AlertDialogTitle } from "../alert-dialog"
import { Calendar } from "../calendar"
import { Command, CommandInput, CommandItem, CommandList } from "../command"
import { Dialog, DialogClose, DialogContent, DialogTitle, DialogTrigger } from "../dialog"
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "../dropdown-menu"
import { Popover, PopoverContent, PopoverTrigger } from "../popover"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "../select"
import { Sheet, SheetContent, SheetTitle } from "../sheet"
import { Switch } from "../switch"

// Radix listens for an outside press a tick after the layer mounts.
const tick = () => act(() => new Promise<void>((done) => setTimeout(done, 0)))
const esc = () => fireEvent.keyDown(document.activeElement ?? document.body, { key: "Escape" })
async function pressOutside() {
  await tick()
  fireEvent.pointerDown(document.querySelector("[data-state=open].fixed.inset-0")!)
  await tick()
}
const leave = { Escape: async () => void esc(), "an outside press": pressOutside }

type ContentProps = React.ComponentProps<typeof DialogContent>

function Form({ children, ...props }: ContentProps) {
  const [open, setOpen] = React.useState(false)
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger>New</DialogTrigger>
      <DialogContent aria-describedby={undefined} {...props}>
        <DialogTitle>Log Work</DialogTitle>
        {children ?? <input aria-label="Did" />}
        <DialogClose>Cancel</DialogClose>
      </DialogContent>
    </Dialog>
  )
}

const show = (ui: React.ReactElement) => {
  render(ui)
  fireEvent.click(screen.getByRole("button", { name: "New" }))
}
const type = () => fireEvent.input(screen.getByLabelText("Did"), { target: { value: "Fixed the loader" } })

describe.each(Object.entries(leave))("DialogContent, on %s", (_, go) => {
  it("closes while nothing was touched", async () => {
    show(<Form />)
    await go()
    expect(screen.queryByRole("dialog")).toBeNull()
  })

  it("stays open with the typed text, and still runs the caller's handlers", async () => {
    const onEscapeKeyDown = vi.fn()
    const onInteractOutside = vi.fn()
    show(<Form onEscapeKeyDown={onEscapeKeyDown} onInteractOutside={onInteractOutside} />)
    type()
    await go()
    expect(screen.getByLabelText("Did")).toHaveValue("Fixed the loader")
    expect(onEscapeKeyDown.mock.calls.length + onInteractOutside.mock.calls.length).toBe(1)
  })
})

describe("DialogContent edits", () => {
  it.each(["Cancel", "Close"])("%s closes a typed dialog, and it reopens clean", async (name) => {
    show(<Form />)
    type()
    fireEvent.click(screen.getByRole("button", { name }))
    expect(screen.queryByRole("dialog")).toBeNull()
    fireEvent.click(screen.getByRole("button", { name: "New" }))
    esc()
    expect(screen.queryByRole("dialog")).toBeNull()
  })

  // None of these fires an input or change event on a field of the form.
  it.each([
    ["a switch", <Switch key="s" aria-label="Recurring" />, () => fireEvent.click(screen.getByRole("switch"))],
    ["a calendar day", <Calendar key="c" mode="single" defaultMonth={new Date(2026, 11, 1)} />, () => fireEvent.click(screen.getByRole("button", { name: /December 15/ }))],
    [
      "Enter in a combobox's search",
      <Command key="k">
        <CommandInput aria-label="Search" />
        <CommandList>
          <CommandItem>Acme</CommandItem>
        </CommandList>
      </Command>,
      () => fireEvent.keyDown(screen.getByRole("combobox"), { key: "Enter" }),
    ],
    ["a removal marked data-edit", <button key="r" type="button" data-edit>Remove</button>, () => fireEvent.click(screen.getByRole("button", { name: "Remove" }))],
    [
      "a dropped file",
      <div key="d">Drop here</div>,
      () => fireEvent.drop(screen.getByText("Drop here"), { dataTransfer: { files: [new File(["x"], "a.xml")] } }),
    ],
  ])("counts %s", async (_, field, edit) => {
    show(<Form>{field}</Form>)
    edit()
    esc()
    await pressOutside()
    expect(screen.getByRole("dialog")).toBeInTheDocument()
  })

  it("counts a value chosen in a Select, whose list is outside the dialog's DOM", async () => {
    show(
      <Form>
        <Select defaultValue="a">
          <SelectTrigger aria-label="Kind"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="a">Alpha</SelectItem>
            <SelectItem value="b">Beta</SelectItem>
          </SelectContent>
        </Select>
      </Form>,
    )
    fireEvent.keyDown(screen.getByRole("combobox", { name: "Kind" }), { key: "Enter" })
    await tick()
    fireEvent.keyDown(screen.getByRole("option", { name: "Beta" }), { key: "Enter" })
    await tick()
    expect(screen.getByRole("combobox", { name: "Kind" })).toHaveTextContent("Beta")
    esc()
    await pressOutside()
    expect(screen.getByRole("dialog")).toBeInTheDocument()
  })

  it("ignores a value the form sets by itself", async () => {
    function Prefilled() {
      const [value, setValue] = React.useState("a")
      return (
        <form>
          {/* A reset or a prefill: the value changes, nobody chose it. */}
          <button type="button" onClick={() => setValue("b")}>Prefill</button>
          <Select value={value} onValueChange={setValue}>
            <SelectTrigger aria-label="Kind"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="a">Alpha</SelectItem>
              <SelectItem value="b">Beta</SelectItem>
            </SelectContent>
          </Select>
        </form>
      )
    }
    show(<Form><Prefilled /></Form>)
    fireEvent.click(screen.getByRole("button", { name: "Prefill" }))
    await tick()
    expect(screen.getByRole("combobox", { name: "Kind" })).toHaveTextContent("Beta")
    esc()
    expect(screen.queryByRole("dialog")).toBeNull()
  })

  it("counts a choice pressed in a Popover, and the press does not close the dialog", async () => {
    show(
      <Form>
        <Popover>
          <PopoverTrigger>Pick</PopoverTrigger>
          <PopoverContent>
            <button type="button" aria-pressed={false}>Acme</button>
          </PopoverContent>
        </Popover>
      </Form>,
    )
    fireEvent.click(screen.getByRole("button", { name: "Pick" }))
    await tick()
    const choice = screen.getByRole("button", { name: "Acme" })
    fireEvent.pointerDown(choice)
    fireEvent.click(choice)
    await tick()
    fireEvent.click(screen.getByRole("button", { name: "Pick" }))
    await pressOutside()
    esc()
    expect(screen.getByRole("dialog", { name: "Log Work" })).toBeInTheDocument()
  })
})

// None of these has a DialogTrigger, so Radix alone leaves focus on the body.
const openers = {
  dialog: (p: Overlay) => (
    <Dialog open={p.open} onOpenChange={p.set}>
      <DialogContent aria-describedby={undefined} onCloseAutoFocus={p.onClose}>
        <DialogTitle>T</DialogTitle>
        <input aria-label="Did" autoFocus />
      </DialogContent>
    </Dialog>
  ),
  sheet: (p: Overlay) => (
    <Sheet open={p.open} onOpenChange={p.set}>
      <SheetContent aria-describedby={undefined} onCloseAutoFocus={p.onClose}>
        <SheetTitle>T</SheetTitle>
      </SheetContent>
    </Sheet>
  ),
  "alert dialog": (p: Overlay) => (
    <AlertDialog open={p.open} onOpenChange={p.set}>
      <AlertDialogContent aria-describedby={undefined} onCloseAutoFocus={p.onClose}>
        <AlertDialogTitle>T</AlertDialogTitle>
        <AlertDialogCancel>Cancel</AlertDialogCancel>
      </AlertDialogContent>
    </AlertDialog>
  ),
}
type Overlay = { open: boolean; set: (open: boolean) => void; onClose?: (e: Event) => void }

function Opener({ kind, onClose }: { kind: keyof typeof openers; onClose?: (e: Event) => void }) {
  const [open, set] = React.useState(false)
  return (
    <>
      <button onClick={() => set(true)}>New</button>
      <button>Elsewhere</button>
      {openers[kind]({ open, set, onClose })}
    </>
  )
}

async function openAndEscape(kind: keyof typeof openers, onClose?: (e: Event) => void) {
  render(<Opener kind={kind} onClose={onClose} />)
  const opener = screen.getByRole("button", { name: "New" })
  opener.focus()
  fireEvent.click(opener)
  await tick()
  esc()
  await tick()
  return opener
}

describe("closing gives focus back", () => {
  it.each(Object.keys(openers) as (keyof typeof openers)[])("to the button that opened a %s", async (kind) => {
    const opener = await openAndEscape(kind)
    await waitFor(() => expect(opener).toHaveFocus())
  })

  it("to the menu's button, when a menu item opened it", async () => {
    function Menu() {
      const [open, set] = React.useState(false)
      return (
        <>
          <DropdownMenu>
            <DropdownMenuTrigger>Actions</DropdownMenuTrigger>
            <DropdownMenuContent>
              <DropdownMenuItem onSelect={() => set(true)}>Edit</DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
          {openers.dialog({ open, set })}
        </>
      )
    }
    render(<Menu />)
    const trigger = screen.getByRole("button", { name: "Actions" })
    trigger.focus()
    fireEvent.keyDown(trigger, { key: "Enter" })
    await tick()
    screen.getByRole("menuitem", { name: "Edit" }).focus()
    fireEvent.keyDown(document.activeElement!, { key: "Enter" })
    await tick()
    esc()
    await tick()
    await waitFor(() => expect(trigger).toHaveFocus())
  })

  it("unless the caller chose its own target", async () => {
    await openAndEscape("dialog", (e) => {
      e.preventDefault()
      screen.getByText("Elsewhere").focus()
    })
    expect(screen.getByText("Elsewhere")).toHaveFocus()
  })
})

