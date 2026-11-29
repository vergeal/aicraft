/** @jsxImportSource react */
import { expect, test } from "bun:test"
import { useState } from "react"
import { flushSync } from "react-dom"
import { createRoot } from "react-dom/client"
import { useSessionOwnership } from "./session-ownership"

test("rejects work captured by a previous session", () => {
  let ownership: ReturnType<typeof useSessionOwnership> | undefined
  let setKey: ((next: string) => void) | undefined

  function Probe(props: { sessionKey: string }) {
    const [key, update] = useState(props.sessionKey)
    setKey = update
    ownership = useSessionOwnership(key)
    return null
  }

  const root = createRoot(document.createElement("div"))
  flushSync(() => root.render(<Probe sessionKey="session-a" />))
  const captured = ownership!.capture()
  let ran = false
  flushSync(() => setKey!("session-b"))
  expect(captured.current()).toBe(false)
  expect(captured.run(() => (ran = true))).toBeUndefined()
  expect(ran).toBe(false)
  flushSync(() => root.unmount())
})
