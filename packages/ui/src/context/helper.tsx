/** @jsxImportSource react */
import { createContext, useContext } from "react"
import { ParentProps } from "../react"
type Ready = {
  ready?: boolean | (() => boolean)
}
/**
 * A context whose provider builds its value from a hook body.
 *
 * `init` is called on every render, like any other hook: the providers built on
 * this helper keep their own state, effects and subscriptions inside it, so
 * calling it once would break the rules of hooks and freeze whatever it read.
 * The value it returns is therefore new on each render, which is what a
 * hook-backed context means in React — consumers re-render with it.
 *
 * The `gate` option renders nothing until the value reports itself ready; a
 * `ready` getter is re-read on every render so a value that becomes ready later
 * still opens.
 */
export function createSimpleContext<T, Props extends Record<string, any>>(
  input: {
    name: string
    init: ((input: Props) => T) | (() => T)
  } & (T extends {
    ready: unknown
  }
    ? {
        gate: boolean
      }
    : {
        gate?: boolean
      }),
) {
  const ctx = createContext<T | undefined>(undefined)
  const provider = (props: ParentProps<Props>) => {
    const value = (input.init as (input: Props) => T)(props)
    const gate = input.gate ?? true
    const ready = value as Ready
    const isReady =
      !gate || ready.ready === undefined || (ready.ready instanceof Function ? ready.ready() : ready.ready)
    return isReady ? <ctx.Provider value={value}>{props.children}</ctx.Provider> : null
  }
  // Every provider built here is otherwise called `provider`, so React's errors and DevTools cannot say which one
  // threw. The context name is the only identity it has; carry it onto the component.
  Object.defineProperty(provider, "name", { value: `${input.name}Provider` })
  return {
    context: ctx,
    provider,
    use() {
      const value = useContext(ctx)
      if (!value) throw new Error(`${input.name} context must be used within a context provider`)
      return value
    },
  }
}
