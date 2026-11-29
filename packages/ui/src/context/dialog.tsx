/** @jsxImportSource react */
import { createPortal } from "react-dom"
import { JSX, createContext, startTransition, useCallback, useContext, useEffect, useRef, useState } from "react"
import { ParentProps } from "../react"
import * as DialogPrimitive from "@radix-ui/react-dialog"
type DialogElement = () => JSX.Element
type FocusReturn = {
  element: HTMLElement
  visible: boolean
  range?: Range
}
type Active = {
  id: string
  node: JSX.Element
  onClose?: () => void
  /** Where focus was before this dialog opened, or before the dialogs it replaced opened. */
  focus?: FocusReturn
}
/** What the layer wrapping one dialog exposes to the stack that drives it. */
type LayerHandle = {
  setClosing: (closing: boolean) => void
  /** How long the dialog stays mounted once it starts closing, so its exit animation can finish. */
  exit: () => number
  returnFocus: () => void
}
type Layer = {
  setBackdropDismiss: (value: boolean) => void
  setExitDuration: (ms: number) => void
  /** Whether the dialog has started closing, so its content stays mounted for an exit animation only. */
  closing: boolean
  /** Close this dialog as its own content would, through the stack rather than the DOM. */
  close: () => void
  container?: HTMLElement
}
const Context = createContext<ReturnType<typeof init> | undefined>(undefined)

// Lets the dialog rendered in a layer opt out of closing on a backdrop click, or ask for a longer exit animation. A
// contained layer also says which element holds it, so presses outside that element leave the dialog open.
const LayerContext = createContext<Layer | undefined>(undefined)
export function useDialogLayer() {
  return useContext(LayerContext)
}

/**
 * One dialog's layer: it owns the per-dialog state a Solid root used to keep
 * alive (open, closing, backdrop dismissal, exit duration) and renders the
 * element it was opened with.
 */
function DialogLayer(props: {
  handle: (handle: LayerHandle | undefined) => void
  active: Active
  container: HTMLElement | undefined
  layer: number
  modal: boolean
  onDismiss: () => void
}) {
  const [closing, setClosing] = useState(false)
  const [backdropDismiss, setBackdropDismiss] = useState(true)
  const layerRef = useRef<HTMLDivElement>(null)
  const exit = useRef(100)
  const { handle, active } = props
  useEffect(() => {
    handle({
      setClosing,
      exit: () => exit.current,
      returnFocus: () => {
        // A close inside a render pass unmounts the dialog, and its focus trap, only when that pass ends.
        if (layerRef.current?.contains(document.activeElement)) return queueMicrotask(() => returnFocus(active.focus, layerRef.current ?? undefined))
        returnFocus(active.focus, layerRef.current ?? undefined)
      },
    })
    return () => handle(undefined)
  }, [handle, active])
  return (
    <DialogPrimitive.Root
      modal={props.modal}
      open={!closing}
      onOpenChange={(open: boolean) => {
        if (!open) props.onDismiss()
      }}
    >
      {createPortal(
        <>
          <DialogPrimitive.Overlay
            data-component="dialog-overlay"
            style={{
              zIndex: String(50 + props.layer * 10),
            }}
            onClick={() => {
              if (backdropDismiss) props.onDismiss()
            }}
          />
          <div
            ref={layerRef}
            data-dialog-layer={props.layer}
            style={{
              position: "fixed",
              inset: "0",
              zIndex: String(50 + props.layer * 10),
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              pointerEvents: "none",
            }}
          >
            <LayerContext.Provider
              value={{
                setBackdropDismiss,
                setExitDuration: (ms) => (exit.current = ms),
                closing,
                close: props.onDismiss,
                container: props.container,
              }}
            >
              {props.active.node}
            </LayerContext.Provider>
          </div>
        </>,
        props.container ?? document.body,
      )}
    </DialogPrimitive.Root>
  )
}

function init() {
  const [stack, setStack] = useState<Active[]>([])
  // The live layer of each dialog on the stack; a dialog that has not rendered its layer yet has none.
  const layers = useRef(new Map<string, LayerHandle>())
  // A dialog is closing from the moment its close starts until its exit animation ends and it is disposed.
  const closing = useRef(new Map<string, ReturnType<typeof setTimeout> | undefined>())
  // The same ids, reactive, so the top dialog that stays open owns the focus trap during an exit animation.
  const [exiting, setExiting] = useState<ReadonlySet<string>>(new Set())
  // The top dialog that stays open. A dialog without an exit animation leaves the DOM as soon as it starts closing, so
  // it stops being the active dialog then, not when it is disposed.
  const top = stack.findLast((item) => !exiting.has(item.id))
  const lock = useRef({
    value: false,
  })
  const state = useRef({
    disposed: false,
  })

  // Detach the stack before disposing, so cleanups that close dialogs find nothing to admit. Every dialog is
  // drained even when one throws. A replaced dialog that was not already closing still hears onClose.
  const disposeAll = (items: Active[], notify: boolean) => {
    const exited = new Set(closing.current.keys())
    setStack([])
    closing.current.forEach((timer) => clearTimeout(timer))
    closing.current.clear()
    setExiting(new Set<string>())
    items.forEach((item) => {
      if (notify && !exited.has(item.id)) isolate(() => item.onClose?.())
      layers.current.delete(item.id)
    })
  }
  useEffect(() => {
    return () => {
      state.current.disposed = true
    }
  }, [])
  const finish = (current: Active) => {
    const layer = layers.current.get(current.id)
    // Scheduled first, so the dialog still goes away when a callback throws.
    closing.current.set(
      current.id,
      setTimeout(() => {
        closing.current.delete(current.id)
        if (closing.current.size === 0) lock.current.value = false
        setExiting((ids) => new Set([...ids].filter((id) => id !== current.id)))
        setStack((items) => items.filter((item) => item.id !== current.id))
        layers.current.delete(current.id)
      }, layer?.exit() ?? 100),
    )
    setExiting((ids) => new Set([...ids, current.id]))
    isolate(() => current.onClose?.())
    layer?.setClosing(true)

    // Only the top open dialog holds focus. It returns before close() does, as a native dialog's does, so an
    // action that runs after closing, such as a palette command that opens the terminal, can move it on.
    if (stack.findLast((item) => item === current || !closing.current.has(item.id)) === current) layer?.returnFocus()
  }

  /** Programmatic close. Without an id it closes the top dialog, one at a time; with an id it never waits. */
  const close = (id?: string) => {
    const current = id ? stack.find((item) => item.id === id) : stack.at(-1)
    if (!current || closing.current.has(current.id) || (!id && lock.current.value)) return
    closing.current.set(current.id, undefined)
    lock.current.value = true
    finish(current)
  }

  const mount = (
    element: DialogElement,
    onClose: (() => void) | undefined,
    key: string | undefined,
    focus: FocusReturn | undefined,
  ) => {
    // A deferred open (e.g. from a focus callback) must not mount after the provider is gone.
    if (state.current.disposed) return
    const id = key ?? Math.random().toString(36).slice(2)
    const active: Active = {
      id,
      node: element(),
      onClose,
      focus,
    }
    setStack((items) => [...items, active])
  }
  const push = (element: DialogElement, onClose?: () => void, id?: string) => {
    lock.current.value = false
    mount(element, onClose, id, captureFocus())
  }
  const show = (element: DialogElement, onClose?: () => void, id?: string) => {
    // A replacement returns focus to where the dialogs it replaces would have, not to their now-removed content.
    const focus = stack.length > 0 ? stack[0].focus : captureFocus()
    disposeAll(stack, true)
    lock.current.value = false
    mount(element, onClose, id, focus)
  }
  return {
    stack,
    layers: layers.current,
    top,
    close,
    show,
    push,
  }
}

/** Runs a dialog callback so its throw is reported without stopping the caller's cleanup. */
function isolate(fn: () => void) {
  try {
    fn()
  } catch (error) {
    console.error("[dialog]", error)
  }
}

/** Remembers the focused element and, in editable content, the caret, which focusing alone does not restore. */
function captureFocus(): FocusReturn | undefined {
  const element = document.activeElement
  if (!(element instanceof HTMLElement) || element === document.body) return
  const selection = document.getSelection()
  // Closing with Escape counts as keyboard use, so Chromium would ring a control the pointer had focused.
  const visible = element.matches(":focus-visible")
  if (!element.isContentEditable || !selection?.rangeCount || !element.contains(selection.anchorNode)) {
    return {
      element,
      visible,
    }
  }
  return {
    element,
    visible,
    range: selection.getRangeAt(0).cloneRange(),
  }
}

/** These dialogs open without a trigger, so Radix has nothing of its own to return focus to. */
function returnFocus(focus: FocusReturn | undefined, layer: HTMLElement | undefined) {
  const active = document.activeElement
  if (!focus?.element.isConnected) return

  // Something outside the closed dialog already has focus, for example because the dialog's onClose moved it.
  if (active && active !== document.body && !layer?.contains(active)) return
  focus.element.focus({
    preventScroll: true,
    focusVisible: focus.visible,
  })
  if (!focus.range || !focus.element.contains(focus.range.commonAncestorContainer)) return
  const selection = document.getSelection()
  selection?.removeAllRanges()
  selection?.addRange(focus.range)
}

/**
 * `container` keeps the dialogs inside one element, as a component preview does: they render in it, non-modal, and the
 * page around it stays usable. The element must be a containing block for fixed positioning (e.g. `contain: layout`).
 */
export function DialogProvider(props: ParentProps<{ container?: HTMLElement }>) {
  const ctx = init()
  const handle = useCallback((id: string, layer: LayerHandle | undefined) => {
    if (layer) ctx.layers.set(id, layer)
    else ctx.layers.delete(id)
  }, [ctx])
  // Escape in the page around a contained stack belongs to the page.
  useEffect(() => {
    if (ctx.stack.length === 0) return
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return
      const within = props.container
      if (within && event.target instanceof Node && !within.contains(event.target)) return

      // A control that cancels its own edit on Escape, such as an inline rename, keeps the dialog open.
      if (event.target instanceof Element && event.target.closest("[data-owns-escape]")) return
      ctx.close()
      event.preventDefault()
      event.stopPropagation()
    }
    window.addEventListener("keydown", onKeyDown, {
      capture: true,
    })
    return () => window.removeEventListener("keydown", onKeyDown, {
      capture: true,
    })
  }, [ctx, props.container])
  return (
    <Context.Provider value={ctx}>
      {props.children}
      <div data-component="dialog-stack">
        {ctx.stack.map((item, index) => (
          <DialogLayer
            key={item.id}
            active={item}
            handle={(layer) => handle(item.id, layer)}
            container={props.container}
            layer={index}
            modal={!props.container && ctx.top?.id === item.id}
            onDismiss={() => ctx.close(item.id)}
          />
        ))}
      </div>
    </Context.Provider>
  )
}
export function useDialog() {
  const ctx = useContext(Context)
  if (!ctx) {
    throw new Error("useDialog must be used within a DialogProvider")
  }
  return {
    /** The top dialog that is open. One that has started closing no longer counts, though it waits to be disposed. */
    get active() {
      return ctx.top
    },
    /**
     * id lets the caller close this dialog later rather than whichever is on top. Opening is deferred; once
     * signal aborts, the open neither mounts nor replaces anything and onClose runs as for a replaced dialog.
     */
    show(element: DialogElement, onClose?: () => void, id?: string, signal?: AbortSignal) {
      return startTransition(() => {
        if (signal?.aborted) return isolate(() => onClose?.())
        ctx.show(element, onClose, id)
      })
    },
    push(element: DialogElement, onClose?: () => void, id?: string, signal?: AbortSignal) {
      return startTransition(() => {
        if (signal?.aborted) return isolate(() => onClose?.())
        ctx.push(element, onClose, id)
      })
    },
    close(id?: string) {
      ctx.close(id)
    },
  }
}
