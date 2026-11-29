/** @jsxImportSource react */
import { useEffect, useMemo } from "react"
import { Accessor } from "@aicraft/ui/react"
/**
 * Runs `run` with `source` when the view is created and whenever `source` changes, as an effect would. A detached
 * view runs nothing; once selected again it runs once if `source` changed meanwhile.
 */
export function createSelectedEffect<T>(source: Accessor<T>, active: Accessor<boolean>, run: (value: T) => void) {
  const changes = useMemo((count: number) => (source(), count + 1), [])
  let ran: number | undefined
  useEffect(() => {
    if (!active()) return
    const change = changes
    if (change === ran) return
    ran = change
    ;(() => run(source()))()
  }, [changes])
}
