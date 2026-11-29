/** @jsxImportSource react */
import { useEffect, useMemo, useRef, useState, type CSSProperties } from "react"

const TRACK = Array.from({ length: 30 }, (_, index) => index % 10)
const DURATION = 600

function normalize(value: number) {
  const modulo = ((value % 10) + 10) % 10
  return modulo <= 10 ? modulo : 0
}

function spin(from: number, to: number, direction: 1 | -1) {
  if (from === to) return 0
  if (direction > 0) return (to - from + 10) % 10
  return -((from - to + 10) % 10)
}

function Digit({ value, direction }: { value: number; direction: 1 | -1 }) {
  const [step, setStep] = useState(value + 10)
  const [animating, setAnimating] = useState(false)
  const last = useRef(value)
  const strip = useRef<HTMLSpanElement>(null)

  // Only a real change starts a roll, and a detached digit settles at once so
  // it never waits for a transition that cannot arrive.
  useEffect(() => {
    const next = value
    const delta = spin(last.current, next, direction)
    last.current = next
    if (!delta) return

    const target = step + delta
    if (!strip.current?.isConnected || target < 0 || target >= TRACK.length) {
      setAnimating(false)
      setStep(next + 10)
      return
    }
    setAnimating(true)
    setStep(target)
    // `step` is read to compute the target but is not a dependency: the roll
    // follows the incoming digit, not the animation state.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value, direction])

  return (
    <span data-slot="animated-number-digit" data-animating={animating ? "true" : "false"}>
      <span data-slot="animated-number-static" data-digit={value} />
      <span
        ref={strip}
        data-slot="animated-number-strip"
        onTransitionEnd={() => {
          setAnimating(false)
          setStep(normalize(step) + 10)
        }}
        style={
          {
            "--animated-number-offset": `${step}`,
            "--animated-number-duration": `var(--tool-motion-odometer-ms, ${DURATION}ms)`,
          } as CSSProperties
        }
      >
        {TRACK.map((cell) => (
          <span key={cell} data-slot="animated-number-cell" data-digit={cell} />
        ))}
      </span>
    </span>
  )
}

export function AnimatedNumber({ value, className }: { value: number; className?: string }) {
  const target = Number.isFinite(value) ? Math.max(0, Math.round(value)) : 0

  // A spare leading zero waits outside the clipped width to roll in. A digit
  // that leaves stays until the width has shrunk past it, so it rolls to zero
  // instead of vanishing.
  const [state, setState] = useState({
    value: target,
    direction: 1 as 1 | -1,
    places: String(target).length + 1,
    resizing: false,
  })
  const box = useRef<HTMLSpanElement>(null)

  useEffect(() => {
    const next = target
    const current = state.value
    if (next === current) return
    const digits = String(next).length

    // A detached number cannot ease its width and would never hear it end, so
    // it settles at once.
    if (!box.current?.isConnected) {
      setState({ direction: next > current ? 1 : -1, value: next, places: digits + 1, resizing: false })
      return
    }

    // Only a change to the digit count eases the width, so a late font swap or
    // zoom never animates it.
    setState({
      direction: next > current ? 1 : -1,
      value: next,
      places: Math.max(state.places, digits + 1),
      resizing: state.resizing || digits !== String(current).length,
    })
    // `places` and `resizing` describe the previous render on purpose.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [target])

  const label = state.value.toString()

  // Place values, most significant first. Keying by place keeps each digit
  // rolling as digits appear and leave.
  const places = useMemo(
    () => Array.from({ length: state.places }, (_, index) => state.places - 1 - index),
    [state.places],
  )

  return (
    <span
      ref={box}
      data-component="animated-number"
      data-resizing={state.resizing ? "true" : "false"}
      className={className}
      aria-label={label}
    >
      {places.map((place) => {
        const digit = Math.floor(state.value / 10 ** place) % 10
        return <Digit key={place} value={digit} direction={state.direction} />
      })}
    </span>
  )
}
