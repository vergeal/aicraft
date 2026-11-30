/** @jsxImportSource react */
import { useMutation } from "@tanstack/react-query"
import { useMemo, useState } from "react"
import { Accessor } from "@aicraft/ui/react"
import { useKeyed, type IpcClient } from "@aicraft/aix/gui"
import type { Wsl, WslInstalledDistro, WslServersState } from "./contract"
import {
  addServerProbePlan,
  createProbeFailureGate,
  runAddableProbePlan,
  type AddServerProbePlan,
  type WslAddServerView,
} from "./model"
export function useWslAddServerProbes(input: {
  state: Accessor<WslServersState | undefined>
  api: () => IpcClient<(typeof Wsl)["spec"]>
  view: Accessor<WslAddServerView>
  adding: Accessor<boolean>
  busy: Accessor<boolean>
  selectedDistro: Accessor<string | null>
  addableInstalledDistros: Accessor<WslInstalledDistro[]>
  onError: (cause: unknown) => void
}) {
  // The gate remembers the probe that failed; a fresh one per render would forget it and let the same probe run forever.
  const [gate] = useState(createProbeFailureGate)
  const probe = useMutation({
    mutationFn: async (command: AddServerProbePlan) => {
      if (command.kind === "addable") {
        await runAddableProbePlan({
          plan: command.plan,
          probeAddable: (distros) =>
            input.api().probeAddable({
              distros,
            }),
        })
        return
      }
      if (command.plan.action === "probeRuntime") await input.api().probeRuntime()
      if (command.plan.action === "refreshDistros") await input.api().refreshDistros()
    },
    onError: input.onError,
    onSettled: (_result, error, command) => {
      if (command) gate.settle(command.key, error === null)
    },
  })

  // The probe main should run next for what the dialog shows: one at a time, and not again after it failed until the
  // user asks to check again. Every input below moves as the dialog does, so the plan is recomputed from them rather
  // than frozen at the first render; `useKeyed` then only re-runs the mutation when the plan's identity changes.
  const nextState = input.state()
  const nextView = input.view()
  const nextAdding = input.adding()
  const nextBusy = input.busy()
  const nextSelectedDistro = input.selectedDistro()
  const nextAddableInstalledDistros = input.addableInstalledDistros()
  const next = useMemo(() => {
    if (probe.isPending) return
    const command = addServerProbePlan({
      state: nextState,
      view: nextView,
      adding: nextAdding,
      busy: nextBusy,
      selectedDistro: nextSelectedDistro,
      addableInstalledDistros: nextAddableInstalledDistros,
    })
    return command && gate.accepts(command.key) ? command : undefined
  }, [probe.isPending, nextState, nextView, nextAdding, nextBusy, nextSelectedDistro, nextAddableInstalledDistros])

  // Asks main to probe; its answer arrives as a new state.
  // The plan is a fresh object every render, so key it by what it asks main to do rather than by identity; otherwise
  // every re-render would look like a new probe and main would be asked again and again.
  useKeyed(
    () => next,
    (command) => probe.mutate(command),
    {
      equals: (previous, next) => previous?.key === next?.key,
    },
  )
  return {
    probingAddable: () => probe.isPending && probe.variables?.kind === "addable",
    resetProbeFailure: () => gate.reset(),
  }
}
