/** @jsxImportSource react */
import { useEffect, useRef } from "react"

const NEVER = Symbol("never-run")

/**
 * Runs `run` with `source` when the view mounts and whenever `source` changes. A detached view runs nothing; once
 * selected again it runs once if `source` changed meanwhile.
 */
export function useSelectedEffect<T>(source: T, active: boolean, run: (value: T) => void) {
  const ran = useRef<T | typeof NEVER>(NEVER)
  // The callback is new on every render, so it is read through a ref instead of being an effect dependency.
  const latest = useRef(run)
  latest.current = run
  useEffect(() => {
    if (!active) return
    if (Object.is(ran.current, source)) return
    ran.current = source
    latest.current(source)
  }, [source, active])
}
