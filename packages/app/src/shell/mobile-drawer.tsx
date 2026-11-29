/** @jsxImportSource react */
import { Dialog } from "@radix-ui/react-dialog"
import { createPortal } from "react-dom"
import { useEffect, useRef, type ReactNode } from "react"
import { clsx } from "clsx"
import { useLanguage } from "@/runtime/i18n/language"
import "./mobile-drawer.css"

export interface MobileDrawerProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  /** Called when the content has finished animating in or out. */
  onContentPresentChange?: (present: boolean) => void
  initialFocus?: () => HTMLElement | undefined
  returnFocus?: () => HTMLElement | undefined
  closeOnOutsideFocus?: boolean
  children?: ReactNode
}

/**
 * A bottom sheet for narrow layouts.
 *
 * Radix Dialog owns the bottom-sheet behaviour: Its `data-state` drives the stylesheet's closing
 * animations, and `PRESENT` is reported once the open state settles so callers
 * that keep content mounted during the exit still see one change.
 */
export function MobileDrawer({
  open,
  onOpenChange,
  onContentPresentChange,
  initialFocus,
  returnFocus,
  children,
}: MobileDrawerProps) {
  const reported = useRef<boolean | undefined>(undefined)

  useEffect(() => {
    const present = open
    if (reported.current === present) return
    reported.current = present
    onContentPresentChange?.(present)
  }, [open, onContentPresentChange])

  useEffect(() => {
    if (!open) return
    const target = initialFocus?.()
    target?.focus()
    return () => returnFocus?.()?.focus()
  }, [open])

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      {children}
    </Dialog.Root>
  )
}

export const MobileDrawerTrigger = Dialog.Trigger
export const MobileDrawerLabel = Dialog.Title
export const MobileDrawerClose = Dialog.Close

export function MobileDrawerContent({ children, className }: { children?: ReactNode; className?: string }) {
  const language = useLanguage()
  return createPortal(
    <Dialog.Portal>
      <Dialog.Overlay data-slot="mobile-drawer-overlay" />
      <Dialog.Content
        forceMount
        data-slot="mobile-drawer-content"
        dir={language.direction()}
        className={clsx(className)}
      >
        <div data-slot="mobile-drawer-handle" aria-hidden="true">
          <span />
        </div>
        {children}
      </Dialog.Content>
    </Dialog.Portal>,
    document.body,
  )
}
