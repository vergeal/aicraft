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
 * The Solid build used `@kitlangton/solid-motion`, whose value is a signal
 * bound to the animation frame loop. React has no such value, so the same
 * damped-spring integration runs here and writes the position into state once
 * per frame. `stiffness`, `damping` and `mass` map directly; `visualDuration`
 * and `bounce` are accepted for compatibility with the call sites.
 */
export function useSpring<K>(target: () => number, options?: Opt | (() => Opt), snapKey?: () => K) {
  const read = () => (options instanceof Function ? options() : options)
  const config = read()
  const stiffness = config?.stiffness ?? DEFAULT.stiffness
  const damping = config?.damping ?? DEFAULT.damping
  const mass = config?.mass ?? DEFAULT.mass

  const [value, setValue] = useState(target)
  const position = useRef(target())
  const velocity = useRef(config?.velocity ?? 0)
  const frame = useRef(0)
  const lastSnap = useRef<K | undefined>(snapKey?.())
  const snapped = snapKey?.()

  useEffect(() => {
    const destination = target()
    if (lastSnap.current !== snapped && snapKey !== undefined) {
      lastSnap.current = snapped
      position.current = destination
      velocity.current = 0
      setValue(destination)
      return
    }

    let previous = performance.now()
    const step = (now: number) => {
      const delta = Math.min((now - previous) / 1000, 1 / 30)
      previous = now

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
  }, [target(), snapped, stiffness, damping, mass])

  return value
}
