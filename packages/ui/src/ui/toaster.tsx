import { CircleAlert } from "lucide-react"

import {
  Toast,
  ToastClose,
  ToastDescription,
  ToastProvider,
  ToastTitle,
  ToastViewport,
} from "./toast"
import { useKitLabels } from "../labels"
import { useToast } from "../use-toast"

export function Toaster() {
  const { toasts } = useToast()
  const labels = useKitLabels()

  return (
    <ToastProvider label={labels.notification}>
      {toasts.map(function ({ id, title, description, action, ...props }) {
        return (
          <Toast key={id} {...props}>
            {props.variant === "destructive" && (
              <CircleAlert aria-hidden className="size-[18px] shrink-0 self-start text-destructive" />
            )}
            <div className="mr-auto grid gap-1">
              {title && <ToastTitle>{title}</ToastTitle>}
              {description && (
                <ToastDescription>{description}</ToastDescription>
              )}
            </div>
            {action}
            <ToastClose />
          </Toast>
        )
      })}
      {/* Radix fills {hotkey} in itself. */}
      <ToastViewport label={labels.notifications} />
    </ToastProvider>
  )
}
