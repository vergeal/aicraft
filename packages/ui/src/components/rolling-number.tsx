/** @jsxImportSource react */
import { useEffect, useRef, useState } from "react"
import { frameLoop, prefersReducedMotion, Spring, type DurationOptions } from "../motion"
const settle: DurationOptions = {
  duration: 0.375,
  bounce: 0,
}

// A whole number whose changed digits roll: up when it grows, down when it shrinks. Each digit rolls inside its own
// box on a bounce-free spring, by transform and opacity only, and swaps at once under reduced motion. Digits are
// tabular, so the width holds while they roll.
export function RollingNumber(props: { value: number; spring?: DurationOptions; className?: string }) {
  const value = Number.isFinite(props.value) ? Math.max(0, Math.round(props.value)) : 0
  // The direction is read against the last number shown, so it is state adjusted during render rather than an effect:
  // React's documented pattern for state derived from a changed prop, and it never renders the old digits twice.
  const [shown, setShown] = useState({ text: String(value), dir: 1 })
  if (shown.text !== String(value)) setShown({ text: String(value), dir: value < Number(shown.text) ? -1 : 1 })
  const text = shown.text
  // Place values, most significant first, so each place keeps its digit box as digits appear and leave.
  const places = Array.from({ length: text.length }, (_, index) => text.length - 1 - index)
  return (
    <span data-component="rolling-number" className={props.className}>
      {places.map((place) => (
        <Digit
          key={place}
          digit={text[text.length - 1 - place] ?? ""}
          dir={shown.dir}
          spring={props.spring ?? settle}
        />
      ))}
    </span>
  )
}
function Digit(props: { digit: string; dir: number; spring: DurationOptions }) {
  const incoming = useRef<HTMLSpanElement>(null)
  const outgoing = useRef<HTMLSpanElement>(null)
  const spring = useRef<Spring | undefined>(undefined)
  const stop = useRef<VoidFunction | undefined>(undefined)
  // Offsets in digit heights, down positive: the new digit enters from `enter`, the old one leaves from `from` to `to`.
  const enter = useRef(0)
  const from = useRef(0)
  const to = useRef(0)
  const progress = () => (spring.current ? Math.max(0, Math.min(1, spring.current.value)) : 1)
  const paint = () => {
    const p = progress()
    roll(incoming.current, enter.current * (1 - p))
    roll(outgoing.current, from.current + (to.current - from.current) * p)
    if (!spring.current && outgoing.current) outgoing.current.dataset.leaving = ""
  }
  const tick = (dt: number) => {
    spring.current?.step(dt)
    if (spring.current?.resting) spring.current = undefined
    paint()
    if (spring.current) return true
    stop.current = undefined
    return false
  }
  const last = useRef(props.digit)
  useEffect(() => {
    const next = props.digit
    const previous = last.current
    last.current = next
    if (!incoming.current || !outgoing.current || next === previous) return
    if (prefersReducedMotion() || !incoming.current.isConnected) {
      incoming.current.textContent = next
      spring.current = undefined
      paint()
      return
    }

    // A change mid-roll carries on from where both digits are, so together they never show less than one digit.
    // Going back to the digit still leaving brings it back from where it is, and the arriving one leaves the way it
    // came. Otherwise the digit nearer the middle leaves from there, and the new one comes in as far out as the other
    // was, so a digit that had barely appeared never crosses the middle.
    const p = progress()
    const now = {
      in: enter.current * (1 - p),
      out: from.current + (to.current - from.current) * p,
    }
    const back = !!spring.current && next === outgoing.current.dataset.leaving
    const near = back || Math.abs(now.in) <= Math.abs(now.out)
    const far = !spring.current ? 1 : Math.min(1, Math.abs(near ? now.out : now.in))
    if (near) outgoing.current.dataset.leaving = previous
    from.current = near ? now.in : now.out
    to.current = -props.dir
    enter.current = back ? now.out : props.dir * far
    incoming.current.textContent = next
    spring.current = Spring.fromDuration(0, props.spring).set(1)
    paint()
    stop.current ??= frameLoop.add(tick)
    // The direction and spring belong to this change too: a new target moves the digit the other way.
  }, [props.digit, props.dir, props.spring])
  useEffect(() => {
    return () => stop.current?.()
  }, [])
  return (
    <span data-slot="rolling-number-digit">
      <span
        data-slot="rolling-number-glyph"
        ref={(element) => {
          incoming.current = element
          if (element) element.textContent = props.digit
        }}
      />
      {/* The leaving digit is drawn from its attribute, so the number's text is only ever the value it shows. */}
      <span data-slot="rolling-number-glyph" data-leaving="" aria-hidden="true" ref={outgoing} />
    </span>
  )
}
function roll(el: HTMLElement | null, offset: number) {
  if (!el) return
  const still = Math.abs(offset) < 0.001
  el.style.transform = still ? "" : `translate3d(0,${(offset * 100).toFixed(2)}%,0)`
  el.style.opacity = still ? "" : (1 - Math.min(1, Math.abs(offset))).toFixed(4)
}
