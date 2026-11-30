/** @jsxImportSource react */
import { describe, expect, test } from "bun:test"
import { flushSync } from "react-dom"
import { createRoot } from "react-dom/client"
import { createAltHold } from "./alt-hold"
describe("createAltHold", () => {
  test("is active only while Alt is held and resets on blur", () => {
    let active: () => boolean = () => false
    let presses = 0
    function Probe() {
      active = createAltHold(true, () => presses++)
      return null
    }
    const root = createRoot(document.createElement("div"))
    flushSync(() => root.render(<Probe />))
    window.dispatchEvent(
      new KeyboardEvent("keydown", {
        key: "Alt",
      }),
    )
    window.dispatchEvent(
      new KeyboardEvent("keydown", {
        key: "Alt",
        repeat: true,
      }),
    )
    expect(active()).toBe(true)
    expect(presses).toBe(1)
    window.dispatchEvent(
      new KeyboardEvent("keyup", {
        key: "Alt",
      }),
    )
    expect(active()).toBe(false)
    window.dispatchEvent(
      new KeyboardEvent("keydown", {
        key: "Alt",
      }),
    )
    window.dispatchEvent(new Event("blur"))
    expect(active()).toBe(false)
    expect(presses).toBe(2)
    flushSync(() => root.unmount())
  })
  test("does nothing outside Desktop", () => {
    let presses = 0
    let active: () => boolean = () => true
    function Probe() {
      active = createAltHold(false, () => presses++)
      return null
    }
    const root = createRoot(document.createElement("div"))
    flushSync(() => root.render(<Probe />))
    flushSync(() => root.unmount())
    window.dispatchEvent(
      new KeyboardEvent("keydown", {
        key: "Alt",
      }),
    )
    expect(active()).toBe(false)
    expect(presses).toBe(0)
  })
})
