/** @jsxImportSource react */
import { useEffect, useRef, useState } from "react"
import type { ShellOutputInput, ShellOutputOutput } from "@aicraft/client/promise"
import { followShellOutput } from "@aicraft/session-ui/tools/shell-output"

import type { SessionActivityItem } from "./activity-chips"
export type ShellEnd = {
  status: "exited" | "timeout" | "killed"
  exit?: number
  // When the shell stopped, so its run time freezes there.
  completed: number
}

// The background work menu shows either the list or one shell. A shell that ends while it is shown keeps its panel,
// with how it ended, until the user goes back or closes the menu.
export function useShellPanel(input: {
  shells: () => readonly SessionActivityItem[]
  stop: (item: SessionActivityItem) => Promise<boolean>
  // How a shell that left the running list ended; undefined once the server no longer knows it.
  ended: (id: string) => Promise<
    | (Omit<ShellEnd, "completed"> & {
        completed?: number
      })
    | undefined
  >
}) {
  // `ending` covers the wait for how a shell that left the list ended.
  const [state, setState] = useState<{
    shell?: SessionActivityItem
    stopping: boolean
    ending: boolean
    end?: ShellEnd
  }>({
    stopping: false,
    ending: false,
  })
  const { shell, end, stopping, ending } = state
  const shells = input.shells
  useEffect(() => {
    if (!shell || end || stopping || ending || shells().some((item) => item.key === shell.key)) return
    const key = shell.key
    setState((current) => ({ ...current, ending: true }))
    void input.ended(shell.target).then((info) => {
      // The panel may have gone back, or the end reported twice, while the answer was in flight.
      setState((current) =>
        current.shell?.key !== key || current.end
          ? current
          : {
              ...current,
              ending: false,
              end: {
                status: info?.status ?? "killed",
                exit: info?.exit,
                completed: info?.completed ?? Date.now(),
              },
            },
      )
    })
  }, [shell, end, stopping, ending, shells, input])
  return {
    state,
    open(item: SessionActivityItem) {
      setState({
        shell: item,
        stopping: false,
        ending: false,
        end: undefined,
      })
    },
    back() {
      setState({
        shell: undefined,
        stopping: false,
        ending: false,
        end: undefined,
      })
    },
    stop() {
      const item = state.shell

      // A shell that already left the list is ending on its own; stopping it now would report it as stopped.
      if (!item || state.end || state.stopping || !input.shells().some((shell) => shell.key === item.key)) return
      setState((current) => ({ ...current, stopping: true }))
      void input.stop(item).then((stopped) => {
        setState((current) => {
          if (current.shell?.key !== item.key) return current
          return {
            ...current,
            stopping: false,
            end: stopped && !current.end ? { status: "killed", completed: Date.now() } : current.end,
          }
        })
      })
    },
  }
}

// Follows one shell's output. When the shell ends the follow restarts for its final snapshot, but a first read still in
// flight is left to land: a stopped shell's output is deleted, so a fresh read from the start would find nothing.
export function useShellTail(input: {
  id: () => string
  directory: () => string
  running: () => boolean
  load: (input: ShellOutputInput) => Promise<ShellOutputOutput>
}) {
  const [output, setOutput] = useState("")
  // The follow's teardown survives the effect re-running: a stopped shell's output is deleted server-side, so a read
  // still in flight is allowed to land before the tail lets go.
  const retiring = useRef(new Set<() => void>())
  const latest = useRef(input)
  latest.current = input
  useEffect(() => {
    const id = input.id()
    let loaded = false
    let retired = false
    const dispose = () => {
      retiring.current.delete(dispose)
      stop()
    }
    const stop = followShellOutput({
      id,
      directory: input.directory(),
      running: input.running(),
      load: input.load,
      onOutput: (text) => {
        loaded = true
        if (!retired || latest.current.id() === id) setOutput(text)
        if (retired) dispose()
      },
    })
    return () => {
      retired = true
      if (loaded) return dispose()
      retiring.current.add(dispose)
    }
  }, [input.id, input.directory, input.running, input.load])
  const pending = retiring.current
  useEffect(() => () => pending.forEach((dispose) => dispose()), [pending])
  return output
}
