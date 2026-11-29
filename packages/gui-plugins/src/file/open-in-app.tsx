import { createPortal } from "react-dom"
import { clsx } from "clsx"
import { JSX, useMemo, useEffect, useState } from "react"
import { produce } from "immer"
import { ParentProps } from "@aicraft/ui/react"
import { AppIcon } from "@aicraft/ui/app-icon"
import { Icon } from "@aicraft/ui/icon"
import { Menu } from "@aicraft/ui/menu"
import { Loader } from "@aicraft/ui/loader"
import { SplitButton, SplitButtonAction, SplitButtonMenuTrigger } from "@aicraft/ui/split-button"
import { showToast } from "@aicraft/ui/toast"
import { Tooltip } from "@aicraft/ui/tooltip"
import { useLatest, usePlugin, type Context, type OS, type MountedSession, type SessionScreen } from "@aicraft/aix/gui"
import type { OpenApp } from "./apps"
import { useShared, type OpenRequest } from "./context"
import { openInAppParentPath } from "./path"
/** @jsxImportSource react */
const MAC_OPEN_APPS = [
  {
    id: "vscode",
    label: "open.app.vscode",
    icon: "vscode",
    openWith: "Visual Studio Code",
  },
  {
    id: "cursor",
    label: "open.app.cursor",
    icon: "cursor",
    openWith: "Cursor",
  },
  {
    id: "zed",
    label: "open.app.zed",
    icon: "zed",
    openWith: "Zed",
  },
  {
    id: "textmate",
    label: "open.app.textmate",
    icon: "textmate",
    openWith: "TextMate",
  },
  {
    id: "antigravity",
    label: "open.app.antigravity",
    icon: "antigravity",
    openWith: "Antigravity",
  },
  {
    id: "terminal",
    label: "open.app.terminal",
    icon: "terminal",
    openWith: "Terminal",
  },
  {
    id: "iterm2",
    label: "open.app.iterm2",
    icon: "iterm2",
    openWith: "iTerm",
  },
  {
    id: "ghostty",
    label: "open.app.ghostty",
    icon: "ghostty",
    openWith: "Ghostty",
  },
  {
    id: "warp",
    label: "open.app.warp",
    icon: "warp",
    openWith: "Warp",
  },
  {
    id: "xcode",
    label: "open.app.xcode",
    icon: "xcode",
    openWith: "Xcode",
  },
  {
    id: "android-studio",
    label: "open.app.androidStudio",
    icon: "android-studio",
    openWith: "Android Studio",
  },
  {
    id: "sublime-text",
    label: "open.app.sublimeText",
    icon: "sublime-text",
    openWith: "Sublime Text",
  },
] as const
const WINDOWS_OPEN_APPS = [
  {
    id: "vscode",
    label: "open.app.vscode",
    icon: "vscode",
    openWith: "code",
  },
  {
    id: "cursor",
    label: "open.app.cursor",
    icon: "cursor",
    openWith: "cursor",
  },
  {
    id: "zed",
    label: "open.app.zed",
    icon: "zed",
    openWith: "zed",
  },
  {
    id: "powershell",
    label: "open.app.powershell",
    icon: "powershell",
    openWith: "powershell",
  },
  {
    id: "sublime-text",
    label: "open.app.sublimeText",
    icon: "sublime-text",
    openWith: "Sublime Text",
  },
] as const
const LINUX_OPEN_APPS = [
  {
    id: "vscode",
    label: "open.app.vscode",
    icon: "vscode",
    openWith: "code",
  },
  {
    id: "cursor",
    label: "open.app.cursor",
    icon: "cursor",
    openWith: "cursor",
  },
  {
    id: "zed",
    label: "open.app.zed",
    icon: "zed",
    openWith: "zed",
  },
  {
    id: "sublime-text",
    label: "open.app.sublimeText",
    icon: "sublime-text",
    openWith: "Sublime Text",
  },
] as const
function openAppsForOS(os: OS) {
  if (os === "macos") return MAC_OPEN_APPS
  if (os === "windows") return WINDOWS_OPEN_APPS
  return LINUX_OPEN_APPS
}

// File manager names match the host's project menus.
function fileManagerApp(os: OS) {
  if (os === "macos")
    return {
      label: "open.finder",
      icon: "finder",
    } as const
  if (os === "windows")
    return {
      label: "open.fileExplorer",
      icon: "file-explorer",
    } as const
  return {
    label: "open.fileManager",
    icon: "finder",
  } as const
}

// A rejection's reason: usually an Error, else whatever the platform rejected with.
const showRequestError = (ctx: Context, err: Error | string) => {
  showToast({
    variant: "error",
    title: ctx.t("common.requestFailed"),
    description: err instanceof Error ? err.message : String(err),
  })
}
export function useOpenInApp(input: { session: MountedSession; path: string; request?: OpenRequest }) {
  const ctx = usePlugin()
  const desktop = ctx.desktop
  const shared = useShared()
  const os = () => desktop?.os ?? "linux"
  const apps = useMemo(() => openAppsForOS(os()), [])
  const fileManager = useMemo(() => fileManagerApp(os()), [])
  const checkAppExists = (app: string) => {
    const cached = shared.installed.get(app)
    if (cached) return cached
    const request = Promise.resolve(desktop?.installed(app))
      .then(Boolean)
      .catch(() => false)
    shared.installed.set(app, request)
    return request
  }

  // Which of the OS's apps are installed; none are listed until the check answers.
  const installed = useLatest(
    () => desktop && apps,
    (list) =>
      Promise.all(list.map((app) => checkAppExists(app.openWith).then((ok) => [app.id, ok] as const))).then(
        (entries) => new Map<OpenApp, boolean>(entries),
      ),
  )
  const options = useMemo(() => {
    return [
      {
        id: "finder",
        label: ctx.t(fileManager.label),
        icon: fileManager.icon,
      },
      ...apps
        .filter((app) => installed.latest?.get(app.id))
        .map((app) => ({
          ...app,
          label: ctx.t(app.label),
        })),
    ] as const
  }, [fileManager, apps])
  const [menu, setMenu] = useState(() => ({
    open: false,
  }))
  const [local, setLocal] = useState<{
    app?: OpenApp
  }>(() => ({}))
  const request = input.request ?? {
    app: () => local.app,
    set: (app: OpenApp | undefined) =>
      setLocal((local) =>
        produce(local, (draft) => {
          draft.app = app
        }),
      ),
  }
  const canOpen = useMemo(
    () =>
      !!desktop &&
      input.session.server.local &&
      !input.path.startsWith("skill://") &&
      !input.path.startsWith("/builtin/"),
    [],
  )
  const current = useMemo(
    () =>
      options.find((o) => o.id === shared.app?.current()) ??
      options[0] ??
      ({
        id: "finder",
        label: fileManager.label,
        icon: fileManager.icon,
      } as const),
    [options, fileManager],
  )
  const opening = request.app !== undefined
  const selectApp = (app: OpenApp | "finder") => {
    if (!options.some((item) => item.id === app)) return
    shared.app?.set(app)
  }
  const openPath = (app: OpenApp | "finder", target = input.path, reveal = false) => {
    if (opening || !canOpen || !desktop) return
    if (!target) return
    const item = options.find((o) => o.id === app)
    const openWith = item && "openWith" in item ? item.openWith : undefined
    request.set(app)
    const launched =
      app === "finder" && reveal
        ? desktop
            .reveal(target)
            .then((revealed) => (revealed ? undefined : desktop.launch(openInAppParentPath(target))))
        : desktop.launch(target, openWith)
    launched
      .catch((err) => showRequestError(ctx, err))
      .finally(() => {
        request.set(undefined)
      })
  }
  const copyPath = (target = input.path) => {
    if (!target) return
    navigator.clipboard
      .writeText(target)
      .then(() => {
        showToast({
          variant: "success",
          // Solid resolves JSX accessors under the toast's render owner, not this imperative call site.
          // SAFETY: the toast inserts `icon` as a child, and Solid's insert renders a function child as an accessor.
          // oxlint-disable-next-line anti-slop/no-chained-type-assertions -- see SAFETY above
          icon: (() => <Icon name="circle-check" />) as unknown as JSX.Element,
          title: ctx.t("common.copied"),
          description: target,
        })
      })
      .catch((err) => showRequestError(ctx, err))
  }
  return {
    canOpen,
    opening,
    current,
    options,
    menu,
    setMenu,
    get open() {
      return menu.open
    },
    setOpen(open: boolean) {
      setMenu((menu) =>
        produce(menu, (draft) => {
          draft.open = open
        }),
      )
    },
    openPath,
    selectApp,
    copyPath,
  }
}
type OpenInAppState = ReturnType<typeof useOpenInApp>
export function OpenInAppMenuItem(props: { session: MountedSession }) {
  const ctx = usePlugin()
  const state = useOpenInApp({
    get session() {
      return props.session
    },
    path: props.session.directory,
    request: useShared().request,
  })
  return (
    state.canOpen &&
    state.current.id !== "finder" && (
      <Menu.Item disabled={state.opening} onSelect={() => state.openPath(state.current.id)}>
        <AppIcon id={state.current.icon} className="size-3.5 shrink-0" />
        {ctx.t("open.ariaLabel", {
          app: state.current.label,
        })}
      </Menu.Item>
    )
  )
}
export default function OpenInAppButton(props: { session: MountedSession; screen: SessionScreen }) {
  const ctx = usePlugin()
  const directory = props.screen.file.root
  const state = useOpenInApp({
    session: props.session,
    path: directory,
    request: useShared().request,
  })
  return (
    directory &&
    state.canOpen && (
      <SplitButton className="session-review-v2-open-in-app" onPointerDown={(event) => event.stopPropagation()}>
        <Tooltip
          placement="bottom"
          value={
            <span>
              {ctx.t("open.ariaLabel", {
                app: state.current.label,
              })}
            </span>
          }
          className="flex items-center"
        >
          <SplitButtonAction
            onPointerDown={(event) => event.stopPropagation()}
            onClick={(event) => {
              event.stopPropagation()
              if (state.opening) return
              state.openPath(state.current.id)
            }}
            disabled={state.opening}
            aria-label={ctx.t("open.ariaLabel", {
              app: state.current.label,
            })}
          >
            {state.opening ? <Loader className="size-4" /> : <AppIcon id={state.current.icon} />}
          </SplitButtonAction>
        </Tooltip>
        <Menu gutter={4} modal={false} placement="bottom-end" open={state.menu.open} onOpenChange={state.setOpen}>
          <Menu.Trigger asChild>
            <SplitButtonMenuTrigger
              disabled={state.opening}
              aria-label={ctx.t("open.menu")}
              onPointerDown={(event) => event.stopPropagation()}
            >
              <Icon name="chevron-down" size="small" />
            </SplitButtonMenuTrigger>
          </Menu.Trigger>
          {createPortal(
            <Menu.Content className="open-in-app-v2-menu">
              <OpenInAppMenuItemsV2 state={state} close={() => state.setOpen(false)} />
            </Menu.Content>,
            document.body,
          )}
        </Menu>
      </SplitButton>
    )
  )
}
export function OpenInAppMenuItemsV2(props: {
  state: OpenInAppState
  path?: string
  reveal?: boolean
  selection?: boolean
  copyPath?: boolean
  close?: () => void
}) {
  const ctx = usePlugin()
  const path = props.path
  return (
    <>
      <Menu.Group>
        <Menu.GroupLabel>{ctx.t("open.in")}</Menu.GroupLabel>
        {props.selection !== false ? (
          <Menu.RadioGroup
            value={props.state.current.id}
            onValueChange={(value) => {
              const option = props.state.options.find((item) => item.id === value)
              if (option) props.state.selectApp(option.id)
            }}
          >
            {props.state.options.map((option) => (
              <Menu.RadioItem
                value={option.id}
                disabled={props.state.opening}
                onSelect={() => {
                  props.state.selectApp(option.id)
                  props.close?.()
                  props.state.openPath(option.id, path, props.reveal)
                }}
              >
                <AppIcon id={option.icon} />
                {option.label}
              </Menu.RadioItem>
            ))}
          </Menu.RadioGroup>
        ) : (
          props.state.options.map((option) => (
            <Menu.Item
              disabled={props.state.opening}
              onSelect={() => {
                props.state.selectApp(option.id)
                props.close?.()
                props.state.openPath(option.id, path, props.reveal)
              }}
            >
              <AppIcon id={option.icon} />
              {option.label}
            </Menu.Item>
          ))
        )}
      </Menu.Group>
      {props.copyPath !== false && (
        <>
          <Menu.Separator />
          <Menu.Item
            onSelect={() => {
              props.close?.()
              props.state.copyPath(path)
            }}
          >
            <Icon name="copy" size="small" className="text-icon-weak" />
            {ctx.t("open.copyPath")}
          </Menu.Item>
        </>
      )}
    </>
  )
}
export function OpenInAppContextMenuV2(
  props: ParentProps<{
    state?: OpenInAppState
    resolvePath: (event: MouseEvent) => string | undefined
    /** Keeps the trigger within its container, for content that clips its own rows rather than scrolling sideways. */
    fit?: boolean
  }>,
) {
  const state = props.state
  if (!state) return props.children
  const [open, setOpen] = useState(false)
  const [path, setPath] = useState("")
  let hoveredRow: HTMLElement | undefined
  const clearHover = () => {
    if (!hoveredRow) return
    delete hoveredRow.dataset.itemContextHover
    hoveredRow = undefined
  }
  useEffect(() => {
    return clearHover
  }, [])
  const closeMenu = () => {
    setOpen(false)
    clearHover()
  }
  return state.canOpen ? (
    <Menu.Context
      modal={false}
      onOpenChange={(next: boolean) => {
        setOpen(next)
        if (!next) clearHover()
      }}
    >
      <Menu.Context.Trigger asChild>
        <div
          className={clsx("h-full w-full flex flex-col min-h-0 flex-1", {
            "min-w-max": !props.fit,
            "min-w-0": props.fit,
          })}
          data-slot="file-tree-v2-context-trigger"
          data-context-menu-open={open ? "" : undefined}
          onContextMenuCapture={(event) => {
            clearHover()
            const next = props.resolvePath(event.nativeEvent)
            if (!next) {
              closeMenu()
              event.preventDefault()
              event.stopPropagation()
              return
            }
            for (const target of event.nativeEvent.composedPath()) {
              if (
                target instanceof HTMLElement &&
                (target.dataset.type === "item" || target.dataset.slot === "file-tree-v2-row")
              ) {
                hoveredRow = target
                target.dataset.itemContextHover = "true"
                break
              }
            }
            setPath(next)
          }}
        >
          {props.children}
        </div>
      </Menu.Context.Trigger>
      {createPortal(
        <Menu.Context.Content className="open-in-app-v2-menu">
          <OpenInAppMenuItemsV2 state={state} path={path} reveal selection={false} close={closeMenu} />
        </Menu.Context.Content>,
        document.body,
      )}
    </Menu.Context>
  ) : (
    props.children
  )
}
