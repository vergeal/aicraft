/** @jsxImportSource react */
import { clsx } from "clsx"
import { useSearchParams } from "react-router"
import { Component, createElement, useEffect, useRef, useState, type ReactNode } from "react"
import { createPortal } from "react-dom"
import { createRoot } from "react-dom/client"
import { DialogProvider } from "@aicraft/ui/context/dialog"
import { useTheme } from "@aicraft/ui/theme"
import { motionGlobals, motionTuning } from "@aicraft/ui/motion-tuning"
import { choice, defineControls, matchesCombo, toolbar, type Field } from "knobs"
import { canvas, commandPalette, restyle, split, toast, type CommandPalette } from "knobs/ui"
import { Tree } from "knobs/ui/react"
import { useLanguage } from "@/runtime/i18n/language"
import { CommentsProvider } from "@/composer/comments"
import { ComposerPersistenceProvider } from "@/composer/persistence"
import { ModelsProvider } from "@/providers/models/models"
import { Contribution } from "@/runtime/plugin/render"
import { ServerProvider, useServer } from "@/runtime/server/current"
import { ServerConnection, useServers } from "@/runtime/server/registry"
import { isServerHealthy } from "@/runtime/server/health-machine"
import { useGlobal } from "@/runtime/server/runtime"
import { SessionRouteFrame } from "@/session/session-frame"
import { SessionUIProvider } from "@/shell/routes/session-ui-provider"
import { FileProvider } from "@/workspaces/files/model"
import { LocationProvider } from "@/workspaces/location"
import {
  fileName,
  knobArgs,
  labEntry,
  labFields,
  stateArgs,
  type LabEntry,
  type StoryArgs,
  type StoryModule,
} from "./catalog"
import { applyMotionPatch, motionFields, motionScopes, motionValues, sameMotion, storyMotion } from "./motion"

// How long Play holds each state at full speed. Slow motion doubles it while the motion itself runs 4× longer, so
// a transition still finishes and Play keeps moving.
const hold = 1600
const searchIcon = `<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5"><circle cx="7" cy="7" r="4.5"/><path d="m10.5 10.5 3 3"/></svg>`
const themeIcon = `<svg viewBox="0 0 16 16"><circle cx="8" cy="8" r="5.5" fill="none" stroke="currentColor" stroke-width="1.5"/><path d="M8 2.5a5.5 5.5 0 0 1 0 11z" fill="currentColor"/></svg>`
const gridIcon = `<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5"><rect x="2.5" y="2.5" width="4.5" height="4.5" rx="1"/><rect x="9" y="2.5" width="4.5" height="4.5" rx="1"/><rect x="2.5" y="9" width="4.5" height="4.5" rx="1"/><rect x="9" y="9" width="4.5" height="4.5" rx="1"/></svg>`

// Standalone stories mount fixture runtimes that must not access the live app's storage.
// Vite needs the patterns as literals in each call.
const modules = import.meta.glob<StoryModule>([
  "../**/*.stories.tsx",
  "../../../ui/src/**/*.stories.tsx",
  "../../../session-ui/src/**/*.stories.tsx",
  "../../../gui-plugins/src/**/*.stories.tsx",
  "!../**/*.standalone.stories.tsx",
])

// Each file's text, for the order its states were written in.
const sources = import.meta.glob<string>(
  [
    "../**/*.stories.tsx",
    "../../../ui/src/**/*.stories.tsx",
    "../../../session-ui/src/**/*.stories.tsx",
    "../../../gui-plugins/src/**/*.stories.tsx",
    "!../**/*.standalone.stories.tsx",
  ],
  {
    query: "?raw",
    import: "default",
  },
)

/** Loads every story file. A file that fails to import is reported rather than hiding the rest. */
async function loadCatalog() {
  const files = Object.entries(modules)
  const results: PromiseSettledResult<LabEntry>[] = []

  // A few files at a time: hundreds of parallel module requests overflow a dev server reached through a proxy.
  for (let index = 0; index < files.length; index += 8) {
    const chunk = files.slice(index, index + 8).map(async ([file, load]) => {
      const [module, source] = await Promise.all([load(), sources[file]?.() ?? ""])
      return labEntry(file, module, source)
    })
    results.push(...(await Promise.allSettled(chunk)))
  }
  return {
    entries: results
      .flatMap((result) => (result.status === "fulfilled" ? [result.value] : []))
      .toSorted((a, b) => a.title.localeCompare(b.title)),
    failed: results.filter((result) => result.status === "rejected").length,
  }
}
type Row = {
  id: string
  label: string
  detail?: string
  children?: Row[]
}
type LabCatalog = {
  entries: LabEntry[]
  failed: number
}

/** The development components lab: every story file in knobs' workspace, rendered with the app's providers and theme. */
export default function ComponentsLab() {
  const language = useLanguage()
  const theme = useTheme()
  const [params, setParams] = useSearchParams() as [
    URLSearchParams,
    (next: Record<string, string | undefined>) => void,
  ]
  const [catalog, setCatalog] = useState<LabCatalog>({ entries: [], failed: 0 })
  const [scheme, setScheme] = useState<"dark" | "light">("dark")
  const palette = useRef<CommandPalette | undefined>(undefined)
  const toggle = useRef<((id: string) => void) | undefined>(undefined)
  const focusTree = useRef<((id?: string) => void) | undefined>(undefined)
  // While browsing the tree by keys, a story that focuses something as it mounts (a dialog, a field) would take the
  // keys away. A press or Tab anywhere ends browsing; a few returns at most, so a story that traps focus still wins.
  const browsing = useRef(0)
  // The key behind the latest selection; none for a press.
  const key = useRef<string | undefined>(undefined)
  const entries = catalog.entries
  const grid = params.get("view") === "grid"
  const story = params.get("story") ?? undefined
  const selected = grid ? undefined : entries.find((entry) => entry.file === story)
  const rows = folder(entries, [])
  const stories = useRef<HTMLDivElement>(null)
  const stage = useRef<HTMLDivElement>(null)
  const open = (file: string) => {
    const active = document.activeElement
    browsing.current = stories.current?.contains(active) ? 3 : 0
    setParams({
      story: file,
      view: undefined,
    })
  }
  const search = () => {
    if (palette.current?.isOpen) return palette.current.close()
    palette.current ??= commandPalette({
      hotkey: false,
      recents: false,
      placeholder: language.t("lab.search"),
      look: {
        theme: scheme,
      },
      commands: () =>
        entries.map((entry) => ({
          id: entry.file,
          label: entry.title.split("/").join(" / "),
          hint: fileName(entry.file),
          keywords: entry.states.map((state) => state.name),
          run: () => open(entry.file),
        })),
    })
    palette.current.open()
  }

  // The catalog is loaded once: the story files do not change under a running lab.
  useEffect(() => {
    let cancelled = false
    void loadCatalog().then((next) => {
      if (!cancelled) setCatalog(next)
    })
    return () => {
      cancelled = true
    }
  }, [])

  // The palette takes its look when it's made, so a theme change disposes it and the next search rebuilds it.
  useEffect(() => {
    palette.current?.dispose()
    palette.current = undefined
  }, [scheme])

  // Ahead of the app's own palette, which listens on the document.
  useEffect(() => {
    const listener = (event: KeyboardEvent) => {
      if (!matchesCombo("Mod+K", event)) return
      event.preventDefault()
      event.stopImmediatePropagation()
      search()
    }
    window.addEventListener("keydown", listener, {
      capture: true,
    })
    return () => window.removeEventListener("keydown", listener, {
      capture: true,
    })
  }, [scheme, entries])

  // A story's modal overlay (a menu or dialog open by default) sets `pointer-events: none` on the body, which would
  // freeze the lab around it. The lab stays usable while it's open.
  useEffect(() => {
    const unblock = document.createElement("style")
    unblock.textContent = "body { pointer-events: auto !important; }"
    document.head.append(unblock)
    return () => unblock.remove()
  }, [])
  useEffect(() => {
    theme.previewColorScheme(scheme)
  }, [scheme])
  useEffect(() => {
    return () => {
      theme.cancelPreview()
      palette.current?.dispose()
    }
  }, [])
  useEffect(() => {
    if (catalog.failed) toast(language.plural("lab.failed", catalog.failed))
  }, [catalog.failed])

  // A press and a key anywhere end key-browsing; the stage restoring focus is what makes a return land in the tree.
  useEffect(() => {
    const press = () => {
      browsing.current = 0
      key.current = undefined
    }
    const keys = (event: KeyboardEvent) => {
      key.current = event.key
      if (event.key === "Tab") browsing.current = 0
    }
    const focus = () => {
      if (browsing.current-- > 0) focusTree.current?.(story)
    }
    window.addEventListener("pointerdown", press, {
      capture: true,
    })
    window.addEventListener("keydown", keys, {
      capture: true,
    })
    stage.current?.addEventListener("focusin", focus)
    return () => {
      window.removeEventListener("pointerdown", press, {
        capture: true,
      })
      window.removeEventListener("keydown", keys, {
        capture: true,
      })
      stage.current?.removeEventListener("focusin", focus)
    }
  }, [story])

  // The split panes own the DOM their content is portalled into, so the split is created once and the
  // three panes' children render into it through portals.
  const [, setReady] = useState(false)
  const layout = useRef<ReturnType<typeof split> | undefined>(undefined)
  useEffect(() => {
    const element = layoutElement.current
    if (!element) return
    const storiesPane = pane()
    const stagePane = pane()
    const inspectorPane = pane()
    const instance = split(element, {
      theme: "dark",
      storage: null,
      panes: [
        {
          id: "stories",
          size: 260,
          min: 200,
          max: 420,
          collapsible: true,
          title: language.t("lab.components"),
          element: storiesPane,
          actions: [
            {
              label: language.t("lab.search"),
              icon: searchIcon,
              shortcut: "Mod+K",
              run: search,
            },
            {
              label: language.t("lab.grid"),
              icon: gridIcon,
              run: () => setParams({ view: grid ? undefined : "grid" }),
            },
            {
              label: language.t("lab.theme"),
              icon: themeIcon,
              run: () => setScheme((current) => (current === "dark" ? "light" : "dark")),
            },
          ],
        },
        {
          id: "stage",
          min: 360,
          element: stagePane,
        },
        {
          id: "inspector",
          size: 300,
          min: 260,
          max: 460,
          collapsible: true,
          title: "",
          element: inspectorPane,
        },
      ],
    })
    layout.current = instance
    setReady(true)
    return () => instance.dispose()
  }, [])
  useEffect(() => {
    layout.current?.pane("stories").title(language.t("lab.components") ?? "", entries.length)
  }, [entries.length])
  useEffect(() => {
    layout.current?.pane("inspector").title(selected?.title.split("/").join(" / ") ?? "")
  }, [selected])
  useEffect(() => {
    if (layout.current) restyle(layout.current.element, { theme: scheme })
  }, [scheme])
  const layoutElement = useRef<HTMLDivElement>(null)
  return (
    <SessionRouteFrame padded>
      <div ref={layoutElement} data-component="components-lab" className="min-h-0 flex-1" />
      {layout.current?.pane("stories").body &&
        createPortal(
          <Tree
            items={rows}
            detail={(row) => row.detail}
            label={language.t("lab.components")}
            expanded={rows.map((row) => row.id)}
            selection={story ? [story] : []}
            // Digits pick the story's states.
            typeahead={(input) => !/^[1-9]$/.test(input)}
            onReady={(tree) => {
              // Opens the folders down to the story in the address, and later ones picked from the palette.
              if (story) tree.reveal(story)
              toggle.current = (id) => tree.expand(id, !tree.isExpanded(id))
              focusTree.current = (id) => tree.focus(id)
            }}
            // Moving by keys selects as it goes, so a folder opens and closes only by a click, Enter, Space or ←/→.
            onSelect={(_, primary) => {
              if (!primary?.startsWith("folder:")) return primary && open(primary)
              if (key.current === undefined || key.current === " ") toggle.current?.(primary)
            }}
            onActivate={(id) => (id.startsWith("folder:") ? toggle.current?.(id) : open(id))}
          />,
          layout.current.pane("stories").body,
        )}
      {layout.current?.pane("stage").body &&
        createPortal(
          !grid ? (
            selected ? (
              <Stage entry={selected} inspector={layout.current.pane("inspector").body} scheme={scheme} />
            ) : (
              <div className="flex size-full items-center justify-center bg-v2-background-bg-base text-[15px] leading-4 text-v2-text-text-faint">
                {language.t("lab.pick")}
              </div>
            )
          ) : (
            <Grid
              entries={entries.filter((entry) => entry.title.startsWith("UI/") || isDialogEntry(entry))}
              scheme={scheme}
              onOpen={open}
            />
          ),
          layout.current.pane("stage").body,
        )}
    </SessionRouteFrame>
  )
}

/** One story on the app's background, with its args and states as a knobs panel in the inspector. */
function Stage(props: { entry: LabEntry; inspector: HTMLElement; scheme: "dark" | "light" }) {
  const language = useLanguage()
  const entry = props.entry
  const fields = labFields(entry)
  const names = entry.states.map((state) => state.name)
  const [args, setArgs] = useState<StoryArgs>(() => stateArgs(entry, 0))
  const [index, setIndex] = useState(0)
  const canvas = useRef<HTMLDivElement>(null)
  const component = entry.component
  const fallback = component && ((values: StoryArgs) => createElement(component, {}))
  // Switching to a state that shares the current render function keeps the mounted instance, so its transitions play.
  const render = entry.states[index]?.render ?? entry.render ?? fallback
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  // The state Play is moving to. Any other change is a hand's, and a hand's change stops Play.
  const advancing = useRef<number | undefined>(undefined)
  const store = useRef<ReturnType<typeof inspect> | undefined>(undefined)
  const motion = useRef(storyMotion(entry.motion))

  // A state is a variant: its chip, a digit, `[` and `]` and Play all apply it, so the panel shows where it is.
  const preset = (next: number) => store.current?.preset(next === 0 ? "default" : (names[next] ?? "default"))
  const step = (by: number) => preset((index + by + names.length) % names.length)
  const pause = () => clearTimeout(timer.current)
  const play = () => {
    clearTimeout(timer.current)
    timer.current = setTimeout(
      () => {
        const next = (index + 1) % names.length
        advancing.current = next
        preset(next)
        play()
      },
      (hold * (motionGlobals.slow.value ? 2 : 1)) / motionGlobals.speed.value,
    )
  }
  const [first, ...rest] = names
  const states: {
    [key: string]: Field
  } =
    first === undefined || rest.length === 0
      ? {}
      : {
          state: choice(first, [first, ...rest], {
            variants: true,
          }),
          play: toolbar(
            [
              {
                id: "previous",
                label: language.t("lab.previous"),
                icon: "M200 48 80 128l120 80ZM48 48h16v160H48Z",
                run: () => step(-1),
              },
              {
                id: "play",
                label: language.t("lab.play"),
                icon: "play",
                run: play,
              },
              {
                id: "pause",
                label: language.t("lab.pause"),
                icon: "pause",
                run: () => clearTimeout(timer.current),
              },
              {
                id: "next",
                label: language.t("lab.next"),
                icon: "M56 48l120 80-120 80ZM192 48h16v160h-16Z",
                run: () => step(1),
              },
            ],
            {
              labels: false,
            },
          ),
        }

  // The story's Knobs join its args here, so the inspector is the one place for its controls. Registering a knob or a
  // replay button (as the story mounts) rebuilds it where it was.
  const inspect = () => {
    const scopes = motionScopes(motion.current)
    return defineControls(
      "components-lab",
      {
        ...states,
        ...fields,
        ...motionFields(motion.current),
      },
      {
        storage: null,
        persist: "none",
        // Beta is a production build, where knobs resolves its production entry: the panel mounts only when shipped.
        ship: () => import("knobs/panel"),
        defaultLabel: {
          ...(first !== undefined && {
            "": first,
          }),
          ...scopes.defaultLabels,
        },
        presets: Object.fromEntries(
          entry.states.slice(1).map((state, offset) => [state.name, knobArgs(fields, stateArgs(entry, offset + 1))]),
        ),
        // A state leaves the Knobs where they are: they're the story's tuning, not part of a state.
        inPresets: scopes.inPresets,
        scopedPresets: scopes.scopedPresets,
        onChange: (patch, values, meta) => {
          applyMotionPatch(motion.current, patch)
          if (!("state" in patch)) {
            if (meta.source !== "preset") pause()
            return setArgs(Object.fromEntries(Object.entries(patch).filter(([key]) => key in fields)))
          }

          // One batch, so a state with its own render function never renders with the previous state's args.
          const next = Math.max(0, names.indexOf(String(values.state)))
          if (next !== advancing.current) pause()
          advancing.current = undefined
          setArgs(stateArgs(entry, next))
          setIndex(next)

          // Undo or a reset moved the state: bring the other knobs to the state's args too.
          if (meta.source !== "preset") queueMicrotask(() => preset(next))
        },
      },
    )
  }

  // The panel is rebuilt where it was whenever the shown motion changes, which is the one thing that changes its
  // fields; the story's args stay its own state. `revision` counts those rebuilds.
  const [revision, setRevision] = useState(0)
  useEffect(() => {
    const next = inspect()
    store.current = next
    next.sync(motionValues(motion.current))
    const unmount = next.mount(props.inspector, {
      theme: props.scheme,
      header: {
        title: false,
        buttons: ["undo", "redo", "reset"],
      },
      variants: false,
      session: false,
      empty: language.t("lab.noControls"),
      hints: {
        digits: "always",
      },
    })

    // A rebuild stays on the state it was showing.
    if (rest.length > 0) next.preset(index === 0 ? "default" : (names[index] ?? "default"))
    return unmount
  }, [index, revision, props.scheme])

  // Coalesced: a story registers its replay buttons one by one.
  useEffect(() => {
    let queued = false
    return motionTuning.subscribe(() => {
      if (queued) return
      queued = true
      queueMicrotask(() => {
        queued = false
        const next = storyMotion(entry.motion)
        if (sameMotion(next, motion.current)) {
          store.current?.sync(motionValues(motion.current))
          return
        }
        motion.current = next
        setRevision((count) => count + 1)
      })
    })
  }, [])
  useEffect(() => {
    return () => clearTimeout(timer.current)
  }, [])

  // Digits pick a state, ahead of anything the story binds.
  useEffect(() => {
    const listener = (event: KeyboardEvent) => {
      const digit = Number(event.key)
      if (names.length < 2 || !Number.isInteger(digit) || digit < 1 || digit > Math.min(9, names.length)) return
      if (event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey || typing(event.target)) return
      event.preventDefault()
      preset(digit - 1)
    }
    window.addEventListener("keydown", listener)
    return () => window.removeEventListener("keydown", listener)
  }, [index])
  return (
    // Contained layout makes the canvas hold its stories' dialogs, which the provider below portals into it.
    // A press inside the story (its own replay buttons, a dock) stops Play rather than being undone by it.
    <div
      ref={canvas}
      className={clsx("flex size-full overflow-auto bg-v2-background-bg-base [contain:layout]", {
        "items-center justify-center p-8": !entry.fullscreen,
        "flex-col": entry.fullscreen,
      })}
      onPointerDown={pause}
    >
      <Workspace>
        <Plugin file={entry.file}>
          <DialogProvider container={canvas.current ?? undefined}>
            {render ? (
              <Boundary
                resetKey={args}
                fallback={(error) => (
                  <pre className="max-w-full whitespace-pre-wrap font-mono text-[13px] leading-4 text-v2-state-fg-danger">
                    {String(error)}
                  </pre>
                )}
              >
                {render(args)}
              </Boundary>
            ) : (
              language.t("lab.empty")
            )}
          </DialogProvider>
        </Plugin>
      </Workspace>
    </div>
  )
}

/**
 * Renders a subtree and reports what it threw, instead of taking the lab down with the story.
 *
 * Deliberately not `@aicraft/ui/react`'s `ErrorBoundary`: a lab story switches state while it is mounted,
 * and a failure has to clear when it does, so that the next state or edit tries again. That reset is what
 * `resetKey` is for; the shared boundary only reports and stays latched until it remounts.
 */
type BoundaryProps = { resetKey: unknown; fallback: (error: unknown) => ReactNode; children?: ReactNode }
class Boundary extends Component<BoundaryProps, { error?: unknown }> {
  state: { error?: unknown } = {}
  static getDerivedStateFromError(error: unknown) {
    return { error }
  }
  componentDidUpdate(previous: BoundaryProps) {
    if (this.state.error !== undefined && previous.resetKey !== this.props.resetKey) this.setState({ error: undefined })
  }
  render() {
    if (this.state.error === undefined) return this.props.children
    return this.props.fallback(this.state.error)
  }
}

/**
 * The provider stack of a draft session in the first project of the first healthy server, so a story that reads the
 * server, models, location or composer state renders as it does in the app. Without a server, stories render bare.
 */
function Workspace(props: { children: ReactNode }) {
  const servers = useServers()
  const global = useGlobal()

  // Kept once picked while the server stays listed: a new pick remounts the story, losing whatever it was showing.
  const [picked] = useState(() =>
    servers.list.find((conn) => isServerHealthy(global.servers.health[ServerConnection.key(conn)])),
  )
  const healthy =
    picked && servers.list.some((conn) => ServerConnection.key(conn) === ServerConnection.key(picked))
      ? picked
      : servers.list.find((conn) => isServerHealthy(global.servers.health[ServerConnection.key(conn)]))
  return healthy ? (
    <ServerProvider conn={healthy}>
      <Project>{props.children}</Project>
    </ServerProvider>
  ) : (
    props.children
  )
}
function Project(props: { children: ReactNode }) {
  const server = useServer()

  // The list puts the most recently active project first, and on a busy server that changes every few seconds. The
  // story keeps the project it started in, so another session's activity never remounts it.
  const [directory] = useState(() => {
    const list = server.ctx.projects.list()
    return list[0]?.worktree
  })
  return directory ? (
    <ModelsProvider directory={directory}>
      <LocationProvider directory={directory}>
        <SessionUIProvider directory={directory} server={server.key}>
          <FileProvider>
            <ComposerPersistenceProvider>
              <CommentsProvider>{props.children}</CommentsProvider>
            </ComposerPersistenceProvider>
          </FileProvider>
        </SessionUIProvider>
      </LocationProvider>
    </ModelsProvider>
  ) : (
    props.children
  )
}

// A story of a plugin renders as its contributions do: inside that plugin's context from the app's host.
function Plugin(props: { file: string; children: ReactNode }) {
  const id = props.file.match(/gui-plugins\/src\/([^/]+)\//)?.[1]
  return id ? <Contribution plugin={id}>{() => <>{props.children}</>}</Contribution> : props.children
}

/** The tree under `path`: a folder for each further title segment and a row for each story, by name. */
function folder(entries: LabEntry[], path: string[]): Row[] {
  const depth = path.length
  const inside = entries.filter((entry) => path.every((segment, index) => entry.title.split("/")[index] === segment))
  const names = [...new Set(inside.flatMap((entry) => entry.title.split("/").slice(depth, -1).slice(0, 1)))]
  return [
    ...names.map((name) => ({
      id: `folder:${[...path, name].join("/")}`,
      label: name,
      children: folder(inside, [...path, name]),
    })),
    ...inside.flatMap((entry) =>
      entry.title.split("/").length === depth + 1
        ? [
            {
              id: entry.file,
              label: entry.title.split("/").at(-1) ?? entry.title,
              // Files may share a title; the file name tells them apart.
              detail:
                inside.filter((other) => other.title === entry.title).length > 1 ? fileName(entry.file) : undefined,
            },
          ]
        : [],
    ),
  ].toSorted((a, b) => a.label.localeCompare(b.label))
}

/** The library's stories on a canvas that pans and zooms, each in its first state; clicking one opens it on its own. */
function Grid(props: { entries: LabEntry[]; scheme: "dark" | "light"; onOpen: (file: string) => void }) {
  const language = useLanguage()
  const element = useRef<HTMLDivElement>(null)
  const onOpen = useRef(props.onOpen)
  onOpen.current = props.onOpen
  useEffect(() => {
    const target = element.current
    if (!target) return
    // One React root per card, reused while that card keeps its element: `render` runs again whenever
    // knobs redraws the items, and a fresh root there would remount the story.
    const roots = new Map<HTMLElement, ReturnType<typeof createRoot>>()
    const board = canvas(target, {
      theme: props.scheme,
      label: language.t("lab.grid"),
      // Neighbours share the library's folder: actions, forms, overlays, then app dialogs.
      items: props.entries
        .toSorted((a, b) => folderOf(a).localeCompare(folderOf(b)))
        .map((entry) => {
          const size = tileSize(entry)
          return {
            id: entry.file,
            title: entry.title.split("/").at(-1),
            w: size.w,
            h: size.h,
            // Each card is its own React root: knobs draws the card and hands over an element to fill.
            render: (card: HTMLElement) => {
              const existing = roots.get(card)
              const root = existing ?? createRoot(card)
              roots.set(card, root)
              root.render(<Tile entry={entry} />)
              return () => {
                root.unmount()
                roots.delete(card)
              }
            },
          }
        }),
    })

    // The canvas captures the pointer to pan, so a card never sees its click: a press that ends where it began opens
    // the story it began on.
    let press:
      | {
          file: string
          x: number
          y: number
        }
      | undefined
    const down = (event: PointerEvent) => {
      const file = event.target instanceof Element ? event.target.closest<HTMLElement>("[data-lab-story]") : null
      press = file?.dataset.labStory
        ? {
            file: file.dataset.labStory,
            x: event.clientX,
            y: event.clientY,
          }
        : undefined
    }
    const up = (event: PointerEvent) => {
      if (press && Math.hypot(event.clientX - press.x, event.clientY - press.y) < 4) onOpen.current(press.file)
      press = undefined
    }
    target.addEventListener("pointerdown", down, true)
    window.addEventListener("pointerup", up, true)
    return () => {
      target.removeEventListener("pointerdown", down, true)
      window.removeEventListener("pointerup", up, true)
      board.dispose()
      for (const root of roots.values()) root.unmount()
    }
  }, [props.entries, props.scheme])
  return <div ref={element} className="size-full" />
}

// A story's first state at its natural size, holding its own dialogs as the stage does.
function Tile(props: { entry: LabEntry }) {
  const canvas = useRef<HTMLDivElement>(null)
  const [mounted, setMounted] = useState(false)
  const component = props.entry.component
  const render = props.entry.states[0]?.render ?? props.entry.render
  return (
    <div
      ref={(node) => {
        canvas.current = node
        if (node) setMounted(true)
      }}
      data-lab-story={props.entry.file}
      className={clsx("relative flex size-full cursor-pointer overflow-hidden bg-v2-background-bg-base [contain:layout]", {
        "items-center justify-center p-4": !props.entry.fullscreen,
        "flex-col": props.entry.fullscreen,
      })}
    >
      {/* The provider waits for the card, so a story that opens a dialog at once opens it inside. */}
      {mounted && (
        <div className="pointer-events-none contents">
          <Plugin file={props.entry.file}>
            <DialogProvider container={canvas.current ?? undefined}>
              <Boundary
                resetKey={props.entry.file}
                fallback={(error) => (
                  <pre className="font-mono text-[12px] text-v2-state-fg-danger">{String(error)}</pre>
                )}
              >
                {render ? render(stateArgs(props.entry, 0)) : component && createElement(component, {})}
              </Boundary>
            </DialogProvider>
          </Plugin>
        </div>
      )}
    </div>
  )
}
function isDialogEntry(entry: LabEntry) {
  return (
    entry.title.startsWith("App/Dialogs/") ||
    entry.file.endsWith("/beta-dialog.stories.tsx") ||
    entry.file.endsWith("/overlays/dialog/dialog.stories.tsx")
  )
}
function tileSize(entry: LabEntry) {
  if (entry.fullscreen)
    return {
      w: 1120,
      h: 720,
    }
  if (isDialogEntry(entry))
    return {
      w: 720,
      h: 820,
    }
  return {
    w: 320,
    h: 240,
  }
}
function folderOf(entry: LabEntry) {
  if (isDialogEntry(entry)) return `1:dialogs:${entry.title}`
  return `0:${entry.file.match(/ui\/src\/([^/]+)\//)?.[1] ?? ""}`
}
function typing(target: EventTarget | null) {
  return target instanceof HTMLElement && (target.isContentEditable || !!target.closest("input, textarea, select"))
}
/** An empty pane body for knobs' split, which takes its content as a node rather than a child. */
function pane() {
  const element = document.createElement("div")
  element.className = "size-full"
  return element
}
