/** @jsxImportSource react */
import { useEffect, useLayoutEffect, useRef, useState } from "react"
import {
  createDisclosureState,
  transitionDisclosure,
  viewDisclosure,
  type DisclosureEffect,
  type DisclosureEvent,
  type DisclosureProps,
  type DisclosureQueue,
  type DisclosureState,
} from "./disclosure-machine"

const deferredMounts: Array<() => void> = []
let deferredFrame: number | undefined
function flushDeferredMounts() {
  // Timeline tools are mounted top-to-bottom, but the viewport starts at the latest turn.
  // Pop from the end so heavy default-open bodies near the bottom become interactive first.
  const mount = deferredMounts.pop()
  deferredFrame = deferredMounts.length > 0 ? requestAnimationFrame(flushDeferredMounts) : undefined
  mount?.()
}
function scheduleDeferredMount(mount: () => void) {
  deferredMounts.push(mount)
  if (deferredFrame === undefined)
    deferredFrame = requestAnimationFrame(() => {
      deferredFrame = requestAnimationFrame(flushDeferredMounts)
    })
  return () => {
    const index = deferredMounts.indexOf(mount)
    if (index >= 0) deferredMounts.splice(index, 1)
    if (deferredMounts.length > 0 || deferredFrame === undefined) return
    cancelAnimationFrame(deferredFrame)
    deferredFrame = undefined
  }
}
function scheduleFrameMount(mount: () => void) {
  const frame = requestAnimationFrame(mount)
  return () => cancelAnimationFrame(frame)
}

export type DisclosureOptions = {
  open?: boolean
  defaultOpen?: boolean
  forceOpen?: boolean
  defer?: boolean
  /** How a body that starts open and deferred waits for its first frame. */
  queue?: DisclosureQueue
  locked?: boolean
  pending?: boolean
  allowOpenWhilePending?: boolean
  onOpenChange?: (open: boolean) => void
}

/**
 * Open state for a collapsible body, controlled when `open` is a boolean and uncontrolled otherwise. An uncontrolled
 * one follows `defaultOpen` until the user toggles it. With `defer`, the body mounts a frame after it opens.
 *
 * The transition rules live in `disclosure-machine`; this hook owns where the state sits (React state), when the
 * machine's effects run (through refs, so a scheduled frame always calls the current callback), and the body mounts the
 * effects ask for.
 */
export function createDisclosure(options: DisclosureOptions) {
  const props: DisclosureProps = {
    open: options.open,
    defaultOpen: options.defaultOpen ?? false,
    forceOpen: options.forceOpen ?? false,
    defer: options.defer ?? false,
  }
  const capabilities = {
    locked: options.locked ?? false,
    pending: options.pending ?? false,
    allowOpenWhilePending: options.allowOpenWhilePending ?? false,
  }
  const queue = options.queue ?? "frame"
  const [state, setState] = useState<DisclosureState>(() => createDisclosureState(props, queue).state)
  // Effects run from timers and callbacks that outlive the render they started in, so they read the current state and
  // options through refs rather than closing over one render's values.
  const stateRef = useRef(state)
  stateRef.current = state
  const latest = useRef({ props, options })
  latest.current = { props, options }
  const cancels = useRef(new Map<number, () => void>())
  const initial = useRef<readonly DisclosureEffect[] | undefined>(undefined)
  if (initial.current === undefined) initial.current = createDisclosureState(props, queue).effects

  const run = (effect: DisclosureEffect) => {
    if (effect.type === "notify") return latest.current.options.onOpenChange?.(effect.open)
    const pending = cancels.current
    if (effect.type === "cancel-mount") {
      pending.get(effect.attempt)?.()
      pending.delete(effect.attempt)
      return
    }
    const ready = () => {
      pending.delete(effect.attempt)
      dispatch({
        type: "mount.ready",
        attempt: effect.attempt,
      })
    }
    pending.set(effect.attempt, (effect.queue === "deferred" ? scheduleDeferredMount : scheduleFrameMount)(ready))
  }

  const dispatch = (event: DisclosureEvent) => {
    const current = stateRef.current
    const next = transitionDisclosure(current, event)
    if (next.state !== current) {
      stateRef.current = next.state
      setState(next.state)
    }
    next.effects.forEach(run)
  }

  // Layout effect, not a passive one: a body that just closed must not paint as mounted for a pass.
  useLayoutEffect(() => {
    dispatch({
      type: "props.sync",
      props,
    })
  }, [props.open, props.defaultOpen, props.forceOpen, props.defer])

  // The effects of the first state run once: a body that starts open and deferred schedules its mount here.
  useEffect(() => {
    initial.current?.forEach(run)
  }, [])

  useEffect(() => {
    const pending = cancels.current
    return () => {
      dispatch({
        type: "disposed",
      })
      for (const cancel of pending.values()) cancel()
      pending.clear()
    }
  }, [])

  const view = viewDisclosure(state, capabilities)
  const setOpen = (value: boolean) =>
    dispatch({
      type: "toggle.requested",
      open: value,
      defer: props.defer,
      capabilities,
    })
  return {
    open: view.open,
    mounted: view.mounted,
    canToggle: view.canToggle,
    setOpen,
    toggle: () => setOpen(!view.open),
  }
}
