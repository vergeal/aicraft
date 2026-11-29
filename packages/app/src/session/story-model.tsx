/** @jsxImportSource react */
import { createStore, setValue } from "@aicraft/ui/state";
import { clsx } from "clsx"
import type { ModelSelection } from "@/providers/models/selection"
import { Composer } from "@/composer/composer"
import type { ComposerModel } from "@/composer/model"
import { SessionHeaderActions } from "@/session/header/session-header-actions"
import {
  SessionComposerRegion,
  type SessionComposerRegionViewController,
} from "@/session/composer/session-composer-region"
import { SessionActivityChips, type SessionActivityItem } from "@/session/composer/activity-chips"
import { SessionComposerLane } from "@/session/composer/composer-lane"
import { SessionTodoPill } from "@/session/composer/todo-pill"
import type { Todo } from "@/session/composer/todos"
import { SettingsProvider } from "@/settings/model"
import { SubagentBar } from "@/session/composer/subagent-bar"
import { SessionPanelFrame, SessionRouteFrame } from "@/session/session-frame"
import type { FormInfo, PermissionRequest, SessionStatus } from "@aicraft/client/promise"
import type { SessionDocument } from "@aicraft/session-ui/document"
import type { TimelineDetail } from "@aicraft/session-ui/timeline/detail"
import { CurrentSessionProviders, STORY_MODEL } from "@aicraft/session-ui/storybook"
import { SessionTimeline } from "@aicraft/session-ui/timeline"
import { createComposerEditor } from "@/composer/editor/interaction"
import type { ComposerPersistedState } from "@/composer/types"
import { Button } from "@aicraft/ui/button"
import { Icon } from "@aicraft/ui/icon"
import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { ComponentProps, JSX } from "react"

import { useLanguage } from "@/runtime/i18n/language"
import type { WebSearchRequestModel } from "./requests/websearch"
const modelReady = Object.assign(() => true, {
  promise: undefined,
}) satisfies ModelSelection["ready"]
const storyComposerModel = {
  id: STORY_MODEL.id,
  providerID: STORY_MODEL.providerID,
  api: {
    id: STORY_MODEL.id,
    url: "https://api.anthropic.com",
    npm: "@ai-sdk/anthropic",
  },
  name: "Claude Sonnet 4",
  family: "claude-sonnet",
  capabilities: {
    temperature: true,
    reasoning: true,
    attachment: true,
    toolcall: true,
    input: {
      text: true,
      audio: false,
      image: true,
      video: false,
      pdf: true,
    },
    output: {
      text: true,
      audio: false,
      image: false,
      video: false,
      pdf: false,
    },
    interleaved: true,
  },
  cost: {
    input: 3,
    output: 15,
    cache: {
      read: 0.3,
      write: 3.75,
    },
  },
  limit: {
    context: 200_000,
    output: 64_000,
  },
  status: "active",
  options: {},
  headers: {},
  release_date: "2025-05-22",
  variants: {
    balanced: {},
  },
  provider: {
    id: STORY_MODEL.providerID,
    name: "Anthropic",
    source: "custom",
    env: [],
    options: {},
    models: {},
  },
  latest: true,
} satisfies NonNullable<ReturnType<ModelSelection["current"]>>
const modelSelection = {
  ready: modelReady,
  key: () => ({
    providerID: storyComposerModel.provider.id,
    modelID: storyComposerModel.id,
  }),
  current: () => storyComposerModel,
  recent: () => [storyComposerModel],
  favorite: {
    list: () => [],
    toggle() {},
  },
  list: () => [storyComposerModel],
  cycle() {},
  set() {},
  visible: () => true,
  setVisibility() {},
  variant: {
    configured: () => STORY_MODEL.variant,
    selected: () => STORY_MODEL.variant,
    current: () => STORY_MODEL.variant,
    list: () => [STORY_MODEL.variant],
    set() {},
    cycle() {},
  },
} satisfies ModelSelection
export type SessionPreviewProps = {
  title: string
  description: string
  document: SessionDocument
  draft?: string
  request?:
    | {
        type: "permission"
        value: PermissionRequest
      }
    | {
        type: "question" | "websearch" | "elicitation"
        value: FormInfo
      }
  reviewOpened?: boolean
  child?: Omit<ComponentProps<typeof SubagentBar>, "onBack">
  activity?: {
    subagents: SessionActivityItem[]
    shells: SessionActivityItem[]
    shell?: ComponentProps<typeof SessionActivityChips>["shell"]
    onOpen?: (item: SessionActivityItem) => void
    onStop?: (item: SessionActivityItem) => Promise<boolean>
  }
  todos?: {
    items: Todo[]
    open?: boolean
  }
  timelineDetail?: TimelineDetail
  /** Content for the side panel, shown beside the timeline while present. */
  side?: JSX.Element
}
export function SessionPreview(props: SessionPreviewProps) {
  const [state, setState] = createStore({
    revision: 1,
  })
  const queryClient = new QueryClient({
    defaultOptions: {
      mutations: {
        retry: false,
      },
    },
  })
  return (
    <QueryClientProvider client={queryClient}>
      {state.revision && (
        <div data-story-revision={state.revision}>
          <SessionSurfaceState
            {...props}
            request={
              props.request?.type === "question"
                ? {
                    type: "question",
                    value: {
                      ...props.request.value,
                      id: `${props.request.value.id}:${state.revision}`,
                    },
                  }
                : props.request
            }
            onReset={() => setState("revision", (value) => value + 1)}
          />
        </div>
      )}
    </QueryClientProvider>
  )
}
export function createPromptController(input: {
  initial: string
  placeholder: string
  status: () => SessionStatus
  onActivity: (activity: string) => void
  onSubmit: (text: string) => void
  onStop: () => void
}) {
  const draft = createStore<ComposerPersistedState>({
    prompt: [
      {
        type: "text",
        content: input.initial,
        start: 0,
        end: input.initial.length,
      },
    ],
    cursor: input.initial.length,
    model: {
      providerID: STORY_MODEL.providerID,
      modelID: STORY_MODEL.id,
      variant: STORY_MODEL.variant,
    },
    context: {
      items: [],
    },
  })
  const interaction = createComposerEditor({
    store: draft,
    commands: () => [],
    context: () => [],
    searchContextFiles: () => [],
    view: {
      placeholder: () => input.placeholder,
      add: {
        onAttach: () => input.onActivity("Opened the local attachment picker"),
      },
      submit: {
        stopping: () => false,
        working: () => input.status().type !== "idle",
        onSubmit: () => {
          const value = interaction.value().trim()
          if (!value) return
          input.onSubmit(value)
          draft[1]("prompt", [
            {
              type: "text",
              content: "",
              start: 0,
              end: 0,
            },
          ])
          draft[1]("cursor", 0)
        },
        onStop: input.onStop,
      },
      shell: {
        onOpen: () => input.onActivity("Changed the composer to shell mode"),
        onClose: () => input.onActivity("Changed the composer to prompt mode"),
      },
    },
  })
  return {
    controller: {
      ...interaction,
      model: {
        selection: modelSelection,
        providerName: storyComposerModel.provider.name,
        paid: true,
        loading: false,
      },
    } satisfies ComposerModel,
    setValue(value: string) {
      draft[1]("prompt", [
        {
          type: "text",
          content: value,
          start: 0,
          end: value.length,
        },
      ])
      draft[1]("cursor", value.length)
    },
  }
}
function SessionSurfaceState(
  props: SessionPreviewProps & {
    onReset: () => void
  },
) {
  const language = useLanguage()
  const side = children(() => props.side)
  const [state, setState] = createStore<{
    activity: string
    reviewOpened: boolean
    request: SessionPreviewProps["request"]
    searchProvider: string
  }>({
    activity: "Ready",
    reviewOpened: props.reviewOpened ?? false,
    request: props.request,
    searchProvider: "random",
  })
  const prompt = createPromptController({
    initial: props.draft ?? "",
    placeholder: language.t(
      props.document.status.type === "idle"
        ? "ui.promptInput.placeholder.normal"
        : "ui.promptInput.placeholder.followUp",
      {
        slash: "/",
        at: "@",
      },
    ),
    status: () => props.document.status,
    onActivity: (activity) => setState("activity", activity),
    onSubmit: (text) => setState("activity", `Submitted locally: ${text}`),
    onStop: () => setState("activity", "Requested a local stop"),
  })
  const region = {
    state: {
      questionRequest: () => (state.request?.type === "question" ? state.request.value : undefined),
      elicitationRequest: () => (state.request?.type === "elicitation" ? state.request.value : undefined),
      websearch: {
        request: () => (state.request?.type === "websearch" ? state.request.value : undefined),
        options: () => [
          {
            value: "exa",
            label: "Exa",
          },
          {
            value: "parallel",
            label: "Parallel",
          },
          {
            value: "tavily",
            label: "Tavily",
          },
        ],
        selected: () => state.searchProvider,
        specific: () => false,
        loading: () => false,
        loadFailed: () => false,
        failed: () => false,
        sending: () => false,
        connected: () => true,
        select: (value) => setState("searchProvider", value),
        retry() {},
        submit: async (value) => {
          setState("request", undefined)
          setState("activity", `Web search selection (local only): ${value}`)
        },
      } satisfies WebSearchRequestModel,
      permissionRequest: () => (state.request?.type === "permission" ? state.request.value : undefined),
      permissionResponding: () => false,
      decide: (response) => {
        setState("request", undefined)
        setState("activity", `Permission response: ${response}`)
      },
      blocked: () => state.request !== undefined,
    },
    centered: () => true,
    onResponseSubmit: () => {
      setState("request", undefined)
      setState("activity", "Submitted the answer locally")
    },
    setDockRef() {},
    child: () => !!props.child,
    showComposer: () => true,
  } satisfies SessionComposerRegionViewController

  // Contain the composer region's z-index as the app's session chat panel does, so portaled menus open above it.
  return (
    <div className="mx-auto h-screen min-h-[640px] w-full max-w-[1440px] isolate">
      <SessionRouteFrame padded>
        <SessionPanelFrame raised>
          <main className="flex min-h-0 flex-1 flex-col">
            <SessionSurfaceHeader
              title={props.title}
              description={props.description}
              reviewVisible
              reviewOpened={state.reviewOpened}
              onReviewToggle={() => setState("reviewOpened", (value) => !value)}
              onReset={props.onReset}
            />
            <CurrentSessionProviders document={props.document}>
              <div className="flex min-h-0 flex-1">
                <section
                  className={clsx({
                    "min-w-0 flex-1 flex-col bg-v2-background-bg-base": true,
                    flex: !state.reviewOpened,
                    "hidden md:flex": state.reviewOpened,
                  })}
                >
                  {/* The padding is inside the scroller, so a tall dock below can shrink the timeline to nothing. */}
                  <div data-slot="story-timeline" className="min-h-0 flex-1 overflow-y-auto">
                    <div className="py-6">
                      <SessionTimeline
                        document={props.document}
                        timelineDetail={props.timelineDetail}
                        editToolDefaultOpen
                        shellToolDefaultOpen
                        className="mx-auto w-full max-w-[840px]"
                      />
                    </div>
                  </div>
                  <SessionComposerRegion
                    controller={region}
                    subagent={
                      props.child && (
                        <SubagentBar
                          {...props.child}
                          onBack={() => setState("activity", "Opened the parent Session locally")}
                        />
                      )
                    }
                    above={
                      <SettingsProvider>
                        <SessionComposerLane>
                          <SessionActivityChips
                            subagents={props.activity?.subagents ?? []}
                            shells={props.activity?.shells ?? []}
                            onOpen={(item) =>
                              props.activity?.onOpen
                                ? props.activity.onOpen(item)
                                : setState("activity", `Opened ${item.label ?? item.key}`)
                            }
                            shell={props.activity?.shell ?? storyShell}
                            onStop={(item) => {
                              if (props.activity?.onStop) return props.activity.onStop(item)
                              setState("activity", `Stopped ${item.label ?? item.key}`)
                              return Promise.resolve(true)
                            }}
                            // The story's only editor is its composer.
                            onEmpty={() => document.querySelector<HTMLElement>('[contenteditable="true"]')?.focus()}
                          />
                          {props.todos && <SessionTodoPill todos={props.todos.items} defaultOpen={props.todos.open} />}
                        </SessionComposerLane>
                      </SettingsProvider>
                    }
                    composer={<Composer model={prompt.controller} borderUnderlay />}
                  />
                </section>
                {side() && (
                  <aside className="flex w-[400px] min-w-0 flex-none flex-col border-l border-v2-border-border-base">
                    {side()}
                  </aside>
                )}
                {!side() && state.reviewOpened && (
                  <aside
                    id="review-panel"
                    className="min-w-0 flex-1 flex flex-col gap-2 border-l border-v2-border-border-base md:max-w-[52%]"
                  >
                    <div className="min-h-0 flex-1" />
                  </aside>
                )}
              </div>
            </CurrentSessionProviders>
            <output className="sr-only" aria-live="polite">
              {state.activity}
            </output>
          </main>
        </SessionPanelFrame>
      </SessionRouteFrame>
    </div>
  )
}
function SessionSurfaceHeader(props: {
  title: string
  description: string
  reviewVisible: boolean
  reviewOpened: boolean
  onReviewToggle: () => void
  onReset: () => void
}) {
  const language = useLanguage()
  return (
    <header className="flex min-h-14 shrink-0 items-center justify-between gap-4 border-b border-v2-border-border-base px-4 py-2">
      <div className="flex min-w-0 items-center gap-3">
        <span className="flex size-8 shrink-0 items-center justify-center rounded-md bg-background-stronger text-icon-base">
          <Icon name="folder" />
        </span>
        <div className="min-w-0">
          <h1 className="truncate text-14-medium text-text-strong">{props.title}</h1>
          <p className="truncate text-12-regular text-text-weak">{props.description}</p>
        </div>
      </div>
      <div className="flex shrink-0 items-center gap-2">
        <SessionHeaderActions
          state={{
            reviewLabel: language.t("command.review.toggle"),
            reviewKeybind: [],
            reviewVisible: props.reviewVisible,
            reviewOpened: props.reviewOpened,
            onReviewToggle: props.onReviewToggle,
          }}
        />
        <Button size="small" variant="neutral" onClick={props.onReset}>
          {language.t("common.reset")}
        </Button>
      </div>
    </header>
  )
}

// Background shells in stories print a fixed transcript and report a clean exit once they leave the list.
const storyShell: ComponentProps<typeof SessionActivityChips>["shell"] = {
  directory: "/story",
  output: (input) => {
    const output = `$ ${input.id}\nReady.\n`
    const cursor = input.cursor ?? 0
    return Promise.resolve({
      location: {
        directory: "/story",
      },
      data: {
        output: output.slice(cursor),
        cursor: output.length,
        size: output.length,
        truncated: false,
      },
    })
  },
  ended: () =>
    Promise.resolve({
      status: "exited",
      exit: 0,
    }),
}
