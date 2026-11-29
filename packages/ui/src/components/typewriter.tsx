/** @jsxImportSource react */
import { clsx } from "clsx"
import { useEffect, createElement } from "react"
import { createStore, mutate, snapshot } from "@aicraft/ui/state"
export const Typewriter = <T extends ValidComponent = "p">(props: { text?: string; class?: string; as?: T }) => {
  const store = createStore({
    typing: false,
    displayed: "",
    cursor: true,
  })
  useEffect(() => {
    const text = props.text
    if (!text) return
    let i = 0
    const timeouts: ReturnType<typeof setTimeout>[] = []
    mutate(store, (d) => { d.typing = true })
    mutate(store, (d) => { d.displayed = "" })
    mutate(store, (d) => { d.cursor = true })
    const getTypingDelay = () => {
      const random = Math.random()
      if (random < 0.05) return 150 + Math.random() * 100
      if (random < 0.15) return 80 + Math.random() * 60
      return 30 + Math.random() * 50
    }
    const type = () => {
      if (i < text.length) {
        mutate(store, (d) => { d.displayed = text.slice(0, i + 1) })
        i++
        timeouts.push(setTimeout(type, getTypingDelay()))
      } else {
        mutate(store, (d) => { d.typing = false })
        timeouts.push(setTimeout(() => mutate(store, (d) => { d.cursor = false }), 2000))
      }
    }
    timeouts.push(setTimeout(type, 200))
    useEffect(() => {
      return () => {
        for (const timeout of timeouts) clearTimeout(timeout)
      }
    }, [])
  }, [])
  return createElement(
    props.as || "p",
    {
      class: props.class,
    },
    <>
      {snapshot(store).displayed}
      {snapshot(store).cursor && (
        <span
          className={clsx({
            "blinking-cursor": !snapshot(store).typing,
          })}
        >
          │
        </span>
      )}
    </>,
  )
}
