/** @jsxImportSource react */
import { useEffect, useRef, useState } from "react"

/**
 * Marks work captured for one session, so a result that arrives after the route moved to another session is dropped.
 * A session switch bumps the generation, which is a plain ref: only the key this object reports is read, and only
 * non-rendering code reads it.
 */
export function useSessionOwnership(sessionKey: string) {
  const current = useRef(sessionKey)
  const generation = useRef(0)
  const [, bump] = useState(0)
  const transition = () => {
    if (sessionKey === current.current) return
    current.current = sessionKey
    generation.current++
    bump((count) => count + 1)
  }
  useEffect(transition, [sessionKey])
  useEffect(
    () => () => {
      generation.current++
    },
    [],
  )
  return {
    key: () => {
      transition()
      return `${generation.current}:${current.current}`
    },
    capture() {
      transition()
      const captured = generation.current
      const profile = current.current
      return {
        key: `${captured}:${profile}`,
        current: () => {
          transition()
          return generation.current === captured
        },
        run<T>(action: () => T) {
          transition()
          if (generation.current !== captured) return
          return action()
        },
      }
    },
  }
}
export type SessionOwnership = ReturnType<typeof useSessionOwnership>
