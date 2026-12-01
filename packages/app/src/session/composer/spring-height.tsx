/** @jsxImportSource react */
import { clsx } from "clsx"
import { useEffect, useRef, useState, type ReactNode } from "react"
import { frameLoop, observeReducedMotion, prefersReducedMotion, Spring, type DurationOptions } from "@aicraft/ui/motion"
import { motionTuning } from "@aicraft/ui/motion-tuning"

const group = "Composer"
const subsection = "Docks"
const presets = {
  snappy: {
    duration: 0.3,
    bounce: 0,
  },
  smooth: {
    duration: 0.4,
    bounce: 0,
  },
  calm: {
    duration: 0.55,
    bounce: 0,
  },
}

// Opening and closing share one height spring, so a dock leaves the way it came.
const morph = motionTuning.spring("docks.morph", {
  label: "Height",
  group,
  subsection,
  description: "Todo, queue and question docks",
  target: '[data-component="session-composer-dock"]',
  shipped: "smooth",
  presets,
})
const fadeIn = motionTuning.spring("docks.fade-in", {
  label: "Fade in",
  group,
  subsection,
  shipped: "smooth",
  presets,
})

// A closing face stays opaque until this much of its box is left, then fades out before the box closes.
const fadeTail = motionTuning.number("docks.fade-tail", {
  label: "Fade-out tail",
  group,
  subsection,
  value: 0.4,
  min: 0.05,
  max: 1,
  step: 0.05,
})
const blur = motionTuning.number("docks.blur", {
  label: "Blur",
  group,
  subsection,
  value: 0,
  min: 0,
  max: 6,
  step: 0.5,
  unit: "px",
})
export const queueStagger = motionTuning.number("docks.stagger", {
  label: "Queue row stagger",
  group,
  subsection,
  value: 0,
  min: 0,
  max: 0.12,
  step: 0.005,
  unit: "s",
  time: "duration",
})
const fade: DurationOptions = {
  duration: 0.15,
  bounce: 0,
}
const snap = (px: number, dpr = window.devicePixelRatio || 1) => Math.round(px * dpr) / dpr
const surface =
  "data-[moving]:overflow-clip data-[dock-border-underlay]:rounded-xl data-[dock-border-underlay]:bg-v2-background-bg-base [[data-color-scheme=dark]_&[data-dock-border-underlay]]:bg-v2-background-bg-layer-01"

type Face<T> = {
  key: string
  value: T
  set: (value: T) => void
  leaving: boolean
  leave: (leaving: boolean) => void
  presence: Spring
  el?: HTMLDivElement
  height: number
}

// The composer and the docks that stand in for it as one surface: a new face grows the region to its height on one
// spring while the old face closes in its own box above or below it, so the two never draw over each other. Faces
// present on mount rest immediately, as does a change to or from a face `instant` picks.
export function ComposerMorph<T extends { key: string }>(props: {
  face: T
  instant?: (face: T) => boolean
  children: (face: T) => ReactNode
}) {
  const born = useRef(performance.now())
  const [faces, setFaces] = useState<Face<T>[]>([makeFace(props.face, 1)])
  const facesRef = useRef(faces)
  facesRef.current = faces
  const root = useRef<HTMLDivElement | null>(null)
  const height = useRef<Spring | undefined>(undefined)
  const stop = useRef<(() => void) | undefined>(undefined)
  const mounted = useRef(true)
  useEffect(
    () => () => {
      mounted.current = false
      stop.current?.()
    },
    [],
  )

  const settle = (list: Face<T>[]) => {
    stop.current?.()
    stop.current = undefined
    height.current = undefined
    root.current?.removeAttribute("data-moving")
    root.current?.removeAttribute("data-dock-border-underlay")
    root.current?.style.removeProperty("height")
    list.forEach((item) => {
      const content = item.el?.firstElementChild instanceof HTMLElement ? item.el.firstElementChild : undefined
      ;["position", "inset-inline", "top", "transform", "clip-path", "opacity"].forEach((prop) =>
        item.el?.style.removeProperty(prop),
      )
      ;["transform", "filter", "mask-image"].forEach((prop) => content?.style.removeProperty(prop))
    })
    setFaces(list.filter((item) => !item.leaving))
    return false
  }

  // Face heights come from a ResizeObserver; this one read happens only when a flight starts.
  const measure = (list: Face<T>[]) => {
    for (const item of list) if (item.el) item.height = item.el.getBoundingClientRect().height
  }

  // Each face gets a box: a closing face keeps its presence's share of its height, and the face coming in takes what is
  // left of the region. During a flight the faces are stacked with transforms and cut to their boxes with clip-path, so
  // only the region's own height changes layout. Under reduced motion the closing faces fade out in full first, then
  // the new face fades in.
  const paintFaces = (list: Face<T>[], shown: number) => {
    const reduced = prefersReducedMotion()
    const leaving = list.filter((item) => item.leaving)
    const waiting = reduced && leaving.some((item) => item.presence.value > 0.01)
    const boxes = new Map(
      leaving.map((item) => [
        item,
        reduced ? (waiting ? item.height : 0) : snap(item.height * Math.max(0, Math.min(1, item.presence.value))),
      ]),
    )
    const used = [...boxes.values()].reduce((sum, box) => sum + box, 0)
    let offset = 0
    list.forEach((item) => {
      if (!item.el) return
      const box = boxes.get(item) ?? (waiting ? 0 : Math.max(0, Math.min(item.height, shown - used)))
      const content = item.el.firstElementChild instanceof HTMLElement ? item.el.firstElementChild : item.el
      item.el.style.position = "absolute"
      item.el.style.insetInline = "0"
      item.el.style.top = "0"
      item.el.style.transform = `translateY(${offset}px)`
      item.el.style.clipPath = `inset(0 0 calc(100% - ${box.toFixed(2)}px) 0)`
      offset += box
      const p = item.leaving
        ? reduced
          ? item.presence.value
          : box / Math.max(1, item.height)
        : item.presence.value
      styleFace(item.el, Math.max(0, Math.min(1, p)), {
        dy: item.leaving ? 0 : 6,
        out: item.leaving,
        hidden: item.height - box,
        content,
      })
    })
  }
  const regionHeight = (list: Face<T>[], spring: Spring) => {
    if (!prefersReducedMotion()) return snap(spring.value)
    const leaving = list.filter((item) => item.leaving && item.presence.value > 0.01)
    return leaving.length ? leaving.reduce((sum, item) => sum + item.height, 0) : spring.target
  }
  const paint = (dt: number) => {
    const list = facesRef.current
    const spring = height.current
    const entering = list.find((item) => !item.leaving)
    if (!root.current || !spring || !entering) return false

    // A face that just mounted has no height until its ResizeObserver reports one.
    if (entering.height > 0 && spring.target !== entering.height) spring.set(entering.height)
    const reduced = prefersReducedMotion()
    if (reduced) spring.snap(entering.height)
    spring.step(dt)
    if (Math.abs(spring.value - spring.target) < 0.5 && Math.abs(spring.velocity) < 5) spring.snap(spring.target)
    const waiting = reduced && list.some((item) => item.leaving && item.presence.value > 0.01)
    list.forEach((item) => {
      if (waiting && !item.leaving) return
      item.presence.step(dt)
      if (Math.abs(item.presence.value - item.presence.target) < 0.01 && Math.abs(item.presence.velocity) < 0.05)
        item.presence.snap(item.presence.target)
    })
    if (spring.resting && list.every((item) => item.presence.resting)) return settle(list)
    const shown = regionHeight(list, spring)
    // Written every frame, never read back: the timeline inset follows the region's real height (as in #57559).
    root.current.style.height = `${shown}px`
    paintFaces(list, shown)
    return true
  }

  const shownFace = props.face
  useEffect(() => {
    const next = shownFace
    const list = facesRef.current
    const current = list.find((item) => !item.leaving)
    if (current?.key === next.key) {
      current.set(next)
      current.value = next
      setFaces([...list])
      return
    }
    if (!root.current || performance.now() - born.current < 250) return setFaces([makeFace(next, 1)])
    if (props.instant?.(next) || list.some((item) => props.instant?.(item.value))) {
      if (stop.current) settle(list)
      return setFaces([makeFace(next, 1)])
    }
    const from = height.current ? height.current.value : root.current.getBoundingClientRect().height
    const reduced = prefersReducedMotion()
    const back = next.key === "composer" ? list.find((item) => item.key === next.key) : undefined
    const entering = back ?? makeFace(next, 0)
    const active = list.filter((item) => item === entering || item.presence.value >= 0.01)
    // The closing box must start at the face's full height, which only a fresh measure knows.
    measure(list)
    active.forEach((item) => {
      if (item === entering) return
      item.leave(true)
      item.leaving = true
      if (item.el?.contains(document.activeElement) && document.activeElement instanceof HTMLElement)
        document.activeElement.blur()
      // A closing face's box closes on the region's spring, so the boxes always add up to the region.
      tune(item.presence, reduced ? fade : morph()).set(0)
    })
    entering.value = next
    entering.set(next)
    entering.leave(false)
    entering.leaving = false
    tune(entering.presence, reduced ? fade : fadeIn()).set(1)
    height.current ??= Spring.fromDuration(from, morph())
    tune(height.current, morph())

    // Docks always stack above the composer, whichever is coming or going.
    const nextFaces = (back ? active : [...active, entering]).toSorted(
      (a, b) => Number(a.key === "composer") - Number(b.key === "composer"),
    )
    const shown = regionHeight(nextFaces, height.current)
    root.current.toggleAttribute("data-moving", true)
    root.current.toggleAttribute("data-dock-border-underlay", true)
    root.current.style.height = `${shown}px`
    paintFaces(nextFaces, shown)
    setFaces(nextFaces)
    stop.current ??= frameLoop.add(paint)
  }, [shownFace, props.instant])

  // A face that turns instant mid-flight lands at once.
  useEffect(() => {
    const list = facesRef.current
    if (stop.current && list.some((item) => props.instant?.(item.value))) settle(list)
  }, [])

  useEffect(() => observeReducedMotion(() => prefersReducedMotion() && stop.current && settle(facesRef.current)), [])

  return (
    <div ref={root} data-slot="composer-morph" className={`relative z-10 flex flex-col ${surface}`}>
      {faces.map((item) => (
        <div
          key={item.key}
          ref={(el) => {
            item.el = el ?? undefined
            if (!el) return
            // 诊断修复：内联 ref 在 React 下每次渲染都会执行，原先每次都 new 一个 ResizeObserver 且从不
            // disconnect，不断累积。按元素只建一次。
            const target = el as Element & { __aicraftFaceObserver?: ResizeObserver }
            if (target.__aicraftFaceObserver) return
            const observer = new ResizeObserver((entries) => {
              const size = entries[0]?.borderBoxSize[0]?.blockSize
              if (size !== undefined) item.height = size
            })
            observer.observe(el)
            target.__aicraftFaceObserver = observer
            if (height.current) paintFaces(facesRef.current, snap(height.current.value))
          }}
          data-slot="composer-face"
          inert={item.leaving}
          aria-hidden={item.leaving || undefined}
          className={clsx("shrink-0", {
            "pointer-events-none": item.leaving,
          })}
        >
          {props.children(item.value)}
        </div>
      ))}
    </div>
  )
}
function makeFace<T extends { key: string }>(value: T, presence: number): Face<T> {
  const face: Face<T> = {
    key: value.key,
    value,
    set: (next: T) => {
      face.value = next
    },
    leaving: false,
    leave: (next: boolean) => {
      face.leaving = next
    },
    presence: new Spring(presence),
    height: 0,
  }
  return face
}
function tune(spring: Spring, options: DurationOptions) {
  spring.omega = (2 * Math.PI) / options.duration
  spring.zeta = 1 - options.bounce
  return spring
}

// A face coming in eases its opacity in late. A face going out stays opaque until only the fade-out tail of its box is
// left, then fades, so it is gone just as its box closes.
function styleFace(
  el: HTMLElement,
  p: number,
  input: {
    dy: number
    out: boolean
    hidden?: number
    content?: HTMLElement
  },
) {
  const content = input.content ?? el
  const hidden = input.hidden ?? 0
  el.style.opacity = `${(input.out ? Math.min(1, p / fadeTail()) : p * p).toFixed(4)}`

  // Movement, blur and the soft edge go on the content inside the clipping box, never on the box itself, so a blur
  // can't bleed past it. Before the content mounts there is nothing to move.
  if (prefersReducedMotion() || content === el) return
  content.style.transform = `translateY(${((1 - p) * input.dy).toFixed(2)}px)`
  content.style.filter = p < 0.999 && blur() > 0 ? `blur(${((1 - p) * blur()).toFixed(2)}px)` : ""
  content.style.maskImage =
    hidden > 0
      ? `linear-gradient(to top, transparent ${hidden}px, var(--v2-background-bg-inverse) ${hidden + Math.min(24, hidden)}px)`
      : ""
}

// Mounts its children when `when` turns truthy and grows them in; when it turns falsy they close and unmount. With
// `instant` they mount and unmount at once.
export function Grow<T>(props: {
  when: T | undefined | null | false
  instant?: boolean
  appear?: boolean
  fade?: boolean
  card?: boolean
  className?: string
  /** The spring it closes on, when it closes alongside other motion that should share it. */
  close?: () => DurationOptions
  onClosed?: () => void
  children: ReactNode | ((item: NonNullable<T>) => ReactNode)
}) {
  const [present, setPresent] = useState(!!props.when)
  const item = useRef<NonNullable<T> | undefined>(undefined)
  if (props.when) item.current = props.when as NonNullable<T>
  const el = useRef<HTMLDivElement | null>(null)
  const entering = useRef(!!props.when && !!props.appear)
  const closed = () => {
    setPresent(false)
    props.onClosed?.()
  }

  // Turning instant mid-grow finishes the grow where it was going.
  useEffect(() => {
    if (props.instant && el.current) growing.get(el.current)?.end?.()
  }, [])

  const when = !!props.when
  useEffect(() => {
    if (when && !present) {
      entering.current = true
      setPresent(true)
    }
  }, [when, present])

  // The transition itself runs after the element for the newly present face exists.
  useEffect(() => {
    const element = el.current
    if (!element) return
    if (when && present && entering.current) {
      entering.current = false
      if (props.instant) return
      grow(element, true, props.fade, props.card, props.close?.(), closed)
      return
    }
    if (when || present) return
    entering.current = false
    if (props.instant) {
      const current = growing.get(element)
      if (current) {
        current.open = false
        current.done = closed
        return current.end?.()
      }
      return closed()
    }
    grow(element, false, props.fade, props.card, props.close?.(), closed)
  }, [when, present])

  if (!present) return null
  const child = typeof props.children === "function" ? item.current && props.children(item.current) : props.children
  return (
    <div
      ref={el}
      inert={!props.when}
      className={[props.className, props.card && "[&:not(:last-child)]:mb-2", surface].filter(Boolean).join(" ")}
    >
      {child}
    </div>
  )
}

type Growth = {
  spring: Spring
  presence: Spring
  open: boolean
  done?: () => void
  end?: () => void
}
const growing = new WeakMap<HTMLElement, Growth>()

function grow(
  el: HTMLElement,
  open: boolean,
  withFade?: boolean,
  card?: boolean,
  close?: DurationOptions,
  done?: () => void,
) {
  const reduced = prefersReducedMotion()
  const current = growing.get(el)
  if (current) {
    current.open = open
    current.done = done
    tune(current.spring, reduced ? fade : open ? morph() : (close ?? morph()))
    tune(current.presence, reduced ? fade : fadeIn())
    return
  }
  const state: Growth = {
    // A closing box starts from its height, which the first frame measures.
    spring: Spring.fromDuration(0, reduced ? fade : open ? morph() : (close ?? morph())),
    // Opening fades in on its own spring; closing fades with the height, inside the closing box.
    presence: Spring.fromDuration(open ? 0 : 1, reduced ? fade : fadeIn()),
    open,
    done,
  }
  growing.set(el, state)
  el.toggleAttribute("data-moving", true)
  el.toggleAttribute("data-dock-border-underlay", !!card)

  // Writes only until the first frame: a grow usually starts inside an input handler that has just changed the DOM,
  // where a read would force a layout that the frame then repeats.
  if (open && !reduced) el.style.height = "0px"
  if ((withFade || reduced) && open) el.style.opacity = "0"
  const content = el.firstElementChild instanceof HTMLElement ? el.firstElementChild : undefined
  let mb = 0
  let prevMb = 0
  let margin = 0
  let full = 0
  let measured = false

  // The content's height is read once, on the first frame, then kept current by a ResizeObserver rather than read
  // every frame.
  const observer = new ResizeObserver((entries) => {
    const size = entries[0]?.borderBoxSize[0]?.blockSize
    if (size !== undefined) full = size + margin
  })
  if (content) observer.observe(content)

  // Runs in the frame loop's read phase, before any of the frame's writes.
  const measure = () => {
    if (measured || !el.isConnected) return
    measured = true
    mb = parseFloat(getComputedStyle(el).marginBottom) || 0
    prevMb =
      (!mb && el.previousElementSibling ? parseFloat(getComputedStyle(el.previousElementSibling).marginBottom) : 0) || 0
    margin = content ? parseFloat(getComputedStyle(content).marginBottom) || 0 : 0
    full = content ? content.getBoundingClientRect().height + margin : 0
    if (!open) state.spring.snap(el.getBoundingClientRect().height)
  }
  const stop = frameLoop.add((dt) => {
    if (!el.isConnected) {
      observer.disconnect()
      growing.delete(el)
      return false
    }
    if (margin < 0) el.style.overflowClipMargin = `${-margin}px`
    const noMotion = prefersReducedMotion()
    const size = state.open ? full : 0
    state.spring.set(size).step(dt)
    if (Math.abs(state.spring.value - size) < 0.5 && Math.abs(state.spring.velocity) < 5) state.spring.snap(size)
    const target = state.open ? 1 : 0
    state.presence.set(target).step(dt)
    if (Math.abs(state.presence.value - target) < 0.01 && Math.abs(state.presence.velocity) < 0.05)
      state.presence.snap(target)
    if (state.spring.resting && (!withFade || !state.open || state.presence.resting)) {
      observer.disconnect()
      growing.delete(el)
      finish(el, state.open, state.done)
      return false
    }
    const value = snap(Math.max(0, state.spring.value))
    const p = Math.max(0, Math.min(1, state.spring.value / Math.max(1, full)))
    const presence = Math.max(0, Math.min(1, state.presence.value))
    if (!noMotion) {
      // Written every frame, never read back: neighbours and the timeline inset follow the real height (as in #57559).
      el.style.height = `${value}px`
      if (mb > 0) el.style.marginBottom = `${snap(mb * p)}px`
      if (prevMb > 0) el.style.marginTop = `${snap(-prevMb * (1 - p))}px`
    }
    if (withFade || noMotion) {
      const inner = el.firstElementChild instanceof HTMLElement ? el.firstElementChild : el
      styleFace(el, state.open ? presence : p, {
        dy: state.open ? 4 : 0,
        out: !state.open,
        hidden: card ? full - value : 0,
        content: inner,
      })
    }
    return true
  }, measure)
  state.end = () => {
    stop()
    observer.disconnect()
    growing.delete(el)
    finish(el, state.open, state.done)
  }
}

function finish(el: HTMLElement, open: boolean, done?: () => void) {
  const content = el.firstElementChild instanceof HTMLElement ? el.firstElementChild : undefined
  el.removeAttribute("data-moving")
  el.removeAttribute("data-dock-border-underlay")
  ;["height", "margin-top", "margin-bottom", "overflow-clip-margin", "opacity", "filter", "transform", "mask-image"].forEach(
    (prop) => {
      el.style.removeProperty(prop)
      content?.style.removeProperty(prop)
    },
  )
  if (!open) done?.()
}

// Fades `rows` in one after another on the fade-in spring, `step` seconds apart, on the shared frame loop. Returns its
// cancellation, which clears what it painted.
export function cascade(rows: HTMLElement[], step: number) {
  const springs = rows.map(() => Spring.fromDuration(0, fadeIn()))
  const clear = () =>
    rows.forEach((el) => ["opacity", "filter", "transform"].forEach((prop) => el.style.removeProperty(prop)))
  let elapsed = 0
  const paintRow = (el: HTMLElement, p: number) => {
    el.style.opacity = `${(p * p).toFixed(4)}`
    el.style.transform = `translateY(${((1 - p) * 4).toFixed(2)}px)`
  }
  rows.forEach((el) => paintRow(el, 0))
  const stop = frameLoop.add((dt) => {
    elapsed += dt
    springs.forEach((spring, index) => {
      if (elapsed < index * step) return
      spring.set(1).step(dt)
      if (Math.abs(spring.value - 1) < 0.01 && Math.abs(spring.velocity) < 0.05) spring.snap(1)
    })
    if (springs.every((spring) => spring.value === 1)) {
      clear()
      return false
    }
    rows.forEach((el, index) => paintRow(el, Math.max(0, Math.min(1, springs[index]!.value))))
    return true
  })
  return () => {
    stop()
    clear()
  }
}
