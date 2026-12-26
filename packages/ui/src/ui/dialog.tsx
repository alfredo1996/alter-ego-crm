import * as DialogPrimitive from "@radix-ui/react-dialog"
import { cva, type VariantProps } from "class-variance-authority"
import { X } from "lucide-react"
import * as React from "react"

import { KitLabel } from "../labels"
import { cn } from "../utils"
import { useReturnFocus } from "./use-return-focus"

// max-h + overflow are load-bearing: without them a form taller than the window
// pushes its own footer off-screen and the dialog becomes impossible to submit.
// grid-cols-[minmax(0,1fr)]: an implicit auto track grows to its widest nowrap or
// truncate child (a long client name), pushing the dialog past a phone's edge.
const dialogContentVariants = cva(
  "fixed left-[50%] top-[50%] z-50 grid grid-cols-[minmax(0,1fr)] max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] translate-x-[-50%] translate-y-[-50%] gap-4 overflow-y-auto rounded-2xl border bg-background p-6 shadow-lg duration-200 data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0 data-[state=closed]:zoom-out-95 data-[state=open]:zoom-in-95 data-[state=closed]:slide-out-to-left-1/2 data-[state=closed]:slide-out-to-top-[48%] data-[state=open]:slide-in-from-left-1/2 data-[state=open]:slide-in-from-top-[48%]",
  {
    variants: {
      size: {
        sm: "max-w-[425px]",
        md: "max-w-lg",
        lg: "max-w-[700px]",
        xl: "max-w-[900px]",
        "2xl": "max-w-5xl",
        full: "max-w-[calc(100vw-2rem)]",
      },
    },
    defaultVariants: {
      size: "md",
    },
  }
)

const Dialog = DialogPrimitive.Root

const DialogTrigger = DialogPrimitive.Trigger

const DialogPortal = DialogPrimitive.Portal

const DialogClose = DialogPrimitive.Close

const DialogOverlay = React.forwardRef<
  React.ElementRef<typeof DialogPrimitive.Overlay>,
  React.ComponentPropsWithoutRef<typeof DialogPrimitive.Overlay>
>(({ className, ...props }, ref) => (
  <DialogPrimitive.Overlay
    ref={ref}
    className={cn(
      "fixed inset-0 z-50 bg-black/40 data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0",
      className
    )}
    {...props}
  />
))
DialogOverlay.displayName = DialogPrimitive.Overlay.displayName

// A choice that fires no input or change event: an option, a switch, a pressed chip, a calendar day,
// and any plain button that changes the form marks itself `data-edit` (a removal).
const PICKS =
  '[role="option"],[role="radio"],[role="checkbox"],[role="switch"],[role="gridcell"],[role="menuitemradio"],[role="menuitemcheckbox"],[aria-pressed],[data-edit]'

type DialogContentProps = React.ComponentPropsWithoutRef<typeof DialogPrimitive.Content> &
  VariantProps<typeof dialogContentVariants>

// Its own component under the Portal, so it mounts on each opening and starts untouched.
// Once something is typed or chosen, a stray press outside or Esc no longer closes the
// dialog; Cancel, the X and the caller's own close still do.
const GuardedContent = React.forwardRef<
  React.ElementRef<typeof DialogPrimitive.Content>,
  DialogContentProps
>(({ className, children, size, ...props }, ref) => {
  const edited = React.useRef(false)
  const onCloseAutoFocus = useReturnFocus(props.onCloseAutoFocus)

  // React events cross portals, so a Select or Popover opened in here reports too. Radix's
  // hidden native controls are aria-hidden: they also fire for a value the form sets itself.
  const onEdit = (event: React.SyntheticEvent) => {
    if ((event.target as Element).getAttribute("aria-hidden") !== "true") edited.current = true
  }
  const onPick = (event: React.SyntheticEvent) => {
    if ((event.target as Element).closest(PICKS)) edited.current = true
  }
  const keep = (event: Event) => {
    if (edited.current) event.preventDefault()
  }

  return (
    <DialogPrimitive.Content
      ref={ref}
      className={cn(dialogContentVariants({ size }), className)}
      {...props}
      onInputCapture={(e) => { onEdit(e); props.onInputCapture?.(e) }}
      onChangeCapture={(e) => { onEdit(e); props.onChangeCapture?.(e) }}
      onClickCapture={(e) => { onPick(e); props.onClickCapture?.(e) }}
      // A Select picks on pointer up or on a key, not on a click.
      onPointerUpCapture={(e) => { onPick(e); props.onPointerUpCapture?.(e) }}
      // A dropped file fills or attaches without an input or change event.
      onDropCapture={(e) => {
        if (e.dataTransfer.files.length > 0) edited.current = true
        props.onDropCapture?.(e)
      }}
      onKeyDownCapture={(e) => {
        // In a combobox's search field (cmdk), Enter chooses the highlighted row.
        if (e.key === "Enter" && (e.target as Element).matches("[cmdk-input]")) edited.current = true
        else if (e.key === "Enter" || e.key === " ") onPick(e)
        props.onKeyDownCapture?.(e)
      }}
      onInteractOutside={(e) => { props.onInteractOutside?.(e); keep(e) }}
      onEscapeKeyDown={(e) => { props.onEscapeKeyDown?.(e); keep(e) }}
      onCloseAutoFocus={onCloseAutoFocus}
    >
      {children}
      {/* 44 px at every width, a ghost button in the corner. */}
      <DialogPrimitive.Close className="absolute right-3 top-3 flex size-11 items-center justify-center rounded-lg text-muted-foreground transition-colors motion-reduce:transition-none hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none">
        <X className="h-4 w-4" />
        <span className="sr-only"><KitLabel name="close" /></span>
      </DialogPrimitive.Close>
    </DialogPrimitive.Content>
  )
})
GuardedContent.displayName = "GuardedContent"

const DialogContent = React.forwardRef<
  React.ElementRef<typeof DialogPrimitive.Content>,
  DialogContentProps
>((props, ref) => (
  <DialogPortal>
    <DialogOverlay />
    <GuardedContent ref={ref} {...props} />
  </DialogPortal>
))
DialogContent.displayName = DialogPrimitive.Content.displayName

const DialogHeader = ({
  className,
  ...props
}: React.HTMLAttributes<HTMLDivElement>) => (
  <div
    className={cn(
      // pr-8: the title clears the 44 px close button.
      "flex flex-col space-y-1.5 pr-8 text-left",
      className
    )}
    {...props}
  />
)
DialogHeader.displayName = "DialogHeader"

// A hairline bar stuck to the bottom of the dialog's own scroll at every width, so Save
// stays in reach in a form taller than the screen: -bottom-6 -mx-6 -mb-6 cancel the
// content's p-6, as the Amend Contract and invoice sheet footers already did. A row, not
// a stack: a pinned bar of two 44 px rows would eat a seventh of a phone's screen, so a
// caller keeps its buttons to one row at 360 px (an icon-only Delete, no third button
// below sm).
const DialogFooter = ({
  className,
  ...props
}: React.HTMLAttributes<HTMLDivElement>) => (
  <div
    className={cn(
      "sticky -bottom-6 -mx-6 -mb-6 flex flex-wrap justify-end gap-2 border-t border-hairline bg-background px-6 py-3.5",
      className
    )}
    {...props}
  />
)
DialogFooter.displayName = "DialogFooter"

const DialogTitle = React.forwardRef<
  React.ElementRef<typeof DialogPrimitive.Title>,
  React.ComponentPropsWithoutRef<typeof DialogPrimitive.Title>
>(({ className, ...props }, ref) => (
  <DialogPrimitive.Title
    ref={ref}
    className={cn(
      "text-xl font-semibold leading-tight tracking-tight",
      className
    )}
    {...props}
  />
))
DialogTitle.displayName = DialogPrimitive.Title.displayName

const DialogDescription = React.forwardRef<
  React.ElementRef<typeof DialogPrimitive.Description>,
  React.ComponentPropsWithoutRef<typeof DialogPrimitive.Description>
>(({ className, ...props }, ref) => (
  <DialogPrimitive.Description
    ref={ref}
    className={cn("text-sm text-muted-foreground", className)}
    {...props}
  />
))
DialogDescription.displayName = DialogPrimitive.Description.displayName

export {
  Dialog,
  DialogPortal,
  DialogOverlay,
  DialogTrigger,
  DialogClose,
  DialogContent,
  dialogContentVariants,
  DialogHeader,
  DialogFooter,
  DialogTitle,
  DialogDescription,
}
