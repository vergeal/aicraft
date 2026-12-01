/** @jsxImportSource react */
import { useEffect, useRef, useState } from "react"

type Opt = Partial<{
  visualDuration: number
  bounce: number
  stiffness: number
  damping: number
  mass: number
  velocity: number
}>

const DEFAULT = { stiffness: 170, damping: 26, mass: 1 }

/**
 * A spring that follows `target`.
 *
 * The previous build drove an external motion library whose value was bound to the animation frame loop. React has no
 * such value, so the same damped-spring integration runs here and writes the position into state once per frame.
 * `stiffness`, `damping` and `mass` map directly; `visualDuration` and `bounce` are accepted for compatibility with
 * the call sites.
 *
 * The frame loop must outlive the renders it causes. Every `setValue` re-renders the caller, so an effect that
 * restarted on each pass would reset `previous` from `performance.now()` before the integration could converge, and
 * the spring would never reach its destination: measured at ~50 renders a second, indefinitely, until React refused
 * the depth. The loop therefore reads the destination from a ref and depends only on the tuning, restarting when the
 * target changes and not when the value moves.
 */
export function useSpring<K>(target: () => number, options?: Opt | (() => Opt), snapKey?: () => K) {
  const config = options instanceof Function ? options() : options
  const stiffness = config?.stiffness ?? DEFAULT.stiffness
  const damping = config?.damping ?? DEFAULT.damping
  const mass = config?.mass ?? DEFAULT.mass

  const [value, setValue] = useState(target)
  const destination = target()
  // The loop owns these; a render must not reset them.
  const position = useRef(destination)
  const velocity = useRef(config?.velocity ?? 0)
  const frame = useRef(0)
  const lastSnap = useRef<K | undefined>(snapKey?.())
  const snapped = snapKey?.()
  // Read by the running loop, so a new destination is followed without restarting it.
  const goal = useRef(destination)
  goal.current = destination

  useEffect(() => {
    if (lastSnap.current !== snapped && snapKey !== undefined) {
      lastSnap.current = snapped
      position.current = goal.current
      velocity.current = 0
      cancelAnimationFrame(frame.current)
      setValue(goal.current)
      return
    }

    let previous = performance.now()
    const step = (now: number) => {
      const delta = Math.min((now - previous) / 1000, 1 / 30)
      previous = now

      const destination = goal.current
      const displacement = destination - position.current
      velocity.current += ((stiffness * displacement - damping * velocity.current) / mass) * delta
      position.current += velocity.current * delta

      if (Math.abs(destination - position.current) < 0.001 && Math.abs(velocity.current) < 0.001) {
        position.current = destination
        velocity.current = 0
        setValue(destination)
        return
      }
      setValue(position.current)
      frame.current = requestAnimationFrame(step)
    }

    cancelAnimationFrame(frame.current)
    frame.current = requestAnimationFrame(step)
    return () => cancelAnimationFrame(frame.current)
  }, [snapped, stiffness, damping, mass, snapKey])

  return value
}
