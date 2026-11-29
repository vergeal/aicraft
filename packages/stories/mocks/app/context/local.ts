/** @jsxImportSource react */
/**
 * A stand-in for the app's local (agent + model) context, for stories.
 *
 * The values are plain data, not accessors: React components read them during
 * render, and the caller re-renders when the provider's state changes. That is
 * the shape the real `useLocal` exposes, so a story and the app read it the
 * same way.
 */
import { createContext, createElement, useContext, useMemo, useState, type ReactNode } from "react"
import { useModels } from "@/providers/models/models"
import { useWorkspaceLocation } from "@/workspaces/location"
import type { ModelKey, ModelSelection } from "../../../../app/src/providers/models/selection"

export type { ModelKey, ModelSelection } from "../../../../app/src/providers/models/selection"

const defaultModel = {
  id: "claude-3-7-sonnet",
  providerID: "anthropic",
  api: {
    id: "claude-3-7-sonnet",
    url: "https://api.anthropic.com",
    npm: "@ai-sdk/anthropic",
  },
  name: "Claude 3.7 Sonnet",
  family: "claude-sonnet",
  capabilities: {
    temperature: true,
    reasoning: true,
    attachment: true,
    toolcall: true,
    input: { text: true, audio: false, image: true, video: false, pdf: true },
    output: { text: true, audio: false, image: false, video: false, pdf: false },
    interleaved: false,
  },
  limit: { context: 200_000, output: 8_192 },
  cost: { input: 3, output: 15, cache: { read: 0.3, write: 3.75 } },
  release_date: "2026-09-01",
  variants: { fast: {}, thinking: {} },
  provider: {
    id: "anthropic",
    name: "Anthropic",
    source: "custom" as const,
    env: [],
    options: {},
    models: {},
  },
  latest: true,
}

const agents = [{ name: "build" }, { name: "review" }, { name: "plan" }]

/** The model surface a story reads, assembled from the real models controller. */
function modelSurface(
  models: ReturnType<typeof useModels>,
  selected: { key?: ModelKey; variant?: string },
  setSelected: (next: { key?: ModelKey; variant?: string }) => void,
): ModelSelection {
  const current = (selected.key && models.find(selected.key)) || models.list[0]
  const asKey = (item: ReturnType<typeof models.find>) =>
    item ? { providerID: item.provider.id, modelID: item.id } : undefined

  return {
    ready: models.ready,
    key: asKey(current),
    current,
    recent: models.recent.list().flatMap((item) => models.find(item) ?? []),
    favorite: {
      list: models.favorite.list().flatMap((item) => models.find(item) ?? []),
      toggle: models.favorite.toggle,
    },
    list: models.list,
    cycle() {},
    set(next?: ModelKey) {
      setSelected({ ...selected, key: next })
    },
    visible: models.visible,
    setVisibility: models.setVisibility,
    variant: {
      configured: () => undefined,
      selected: () => selected.variant,
      current: () => selected.variant,
      list: () => Object.keys(current?.variants ?? {}),
      set(next?: string) {
        setSelected({ ...selected, variant: next })
      },
      cycle() {},
    },
  }
}

function makeDefaultLocal(model: ReturnType<typeof useModels>["list"][number] | undefined): LocalValue {
  return {
    slug: "c3Rvcnk=",
    agent: {
      list: agents,
      visible: true,
      current: agents[0],
      set() {},
      move() {},
    },
    model: {
      ready: Object.assign(() => true, { promise: undefined as Promise<unknown> | undefined }),
      key: model ? { providerID: model.provider.id, modelID: model.id } : undefined,
      current: model,
      recent: model ? [model] : [],
      favorite: { list: [], toggle() {} },
      list: model ? [model] : [],
      cycle() {},
      set() {},
      visible: () => true,
      setVisibility() {},
      variant: {
        configured: () => undefined,
        selected: () => undefined,
        current: () => undefined,
        list: () => Object.keys(model?.variants ?? {}),
        set() {},
        cycle() {},
      },
    } satisfies ModelSelection,
  }
}

type LocalValue = {
  slug: string
  model: ModelSelection
  agent: {
    list: Array<{ name: string }>
    visible: boolean
    current: { name: string }
    set: (value?: string) => void
    move: () => void
  }
}

const LocalContext = createContext<LocalValue | null>(null)

export function LocalProvider({ children }: { children?: ReactNode }) {
  const models = useModels()
  const location = useWorkspaceLocation()
  const [selected, setSelected] = useState<{ key?: ModelKey; variant?: string }>({})
  const [agent, setAgent] = useState(agents[0].name)

  const value = useMemo<LocalValue>(
    () => ({
      ...makeDefaultLocal(models.list[0] ?? defaultModel),
      slug: btoa(location().directory),
      agent: {
        list: agents,
        visible: true,
        current: agents.find((item) => item.name === agent) ?? agents[0],
        set(next?: string) {
          setAgent(agents.find((item) => item.name === next)?.name ?? agents[0].name)
        },
        move() {},
      },
      model: modelSurface(models, selected, setSelected),
    }),
    [models, location, selected, agent],
  )

  return createElement(LocalContext.Provider, { value }, children)
}

export function useLocal() {
  // Outside a provider there is no models registry to draw from, so the
  // fallback reports "no model selected" rather than inventing one.
  return useContext(LocalContext) ?? makeDefaultLocal(undefined)
}
