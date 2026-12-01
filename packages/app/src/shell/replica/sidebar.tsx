/** @jsxImportSource react */
import { createPortal } from "react-dom"
import { clsx } from "clsx"
import { useCallback, useEffect, useRef, useState } from "react"
import { Accessor } from "@aicraft/ui/react"
import { Schema } from "effect"
import { useNavigate } from "react-router"
import { DragDropProvider, PointerSensor } from "@dnd-kit/react"
import { isSortable, useSortable } from "@dnd-kit/react/sortable"
import { Accessibility, Feedback, PointerActivationConstraints } from "@dnd-kit/dom"
import { RestrictToVerticalAxis } from "@dnd-kit/abstract/modifiers"
import { RestrictToElement } from "@dnd-kit/dom/modifiers"
import { Button } from "@aicraft/ui/button"
import { useDialog } from "@aicraft/ui/context/dialog"
import { Dialog, DialogFooter, DialogHeader, DialogTitleGroup } from "@aicraft/ui/dialog"
import { Menu } from "@aicraft/ui/menu"
import { Icon } from "@aicraft/ui/icon"
import { InlineInput } from "@aicraft/ui/inline-input"
import { Tooltip } from "@aicraft/ui/tooltip"
import { displayName } from "@aicraft/ui/project-avatar"
import { useLanguage } from "@/runtime/i18n/language"
import { ServerConnection } from "@/runtime/server/registry"
import { useGlobal } from "@/runtime/server/runtime"
import { usePlatform } from "@/runtime/platform/platform"
import { Persistence } from "@/runtime/persistence/schema"
import { Persist, usePersisted } from "@/runtime/persistence/storage"
import { arrayMove } from "@/runtime/array-move"
import { useSettingsSurface } from "@/settings/surface"
import { usePinnedSessions } from "@/session/pins"
import { sessionLabel } from "@/session/title"
import { SessionMenuCopyID, useCopySessionID, useCopyText } from "@/session/menu-items"
import { SessionSettingsDialog } from "@/session/settings-dialog"
import { sessionTreeIDs } from "@/session/requests/session-request-tree"
import { useTabs } from "@/shell/tabs/tabs"
import { useLayout, type LocalProject } from "@/shell/state/layout"
import { homeProjectDirectories, promoteAwaitingReview } from "@/shell/layout/helpers"
import { addProjects } from "@/home/projects/add"
import { createProjectActions } from "@/home/projects/actions"
import { fileManagerApp } from "@/home/projects/file-manager"
import { useRenameProject } from "@/home/projects/rename"
import { useDirectoryPicker } from "@/workspaces/selection/picker"
import { showToast } from "@/shell/notifications/toast"
import { sessionHref } from "@/shell/routes/session"
import { createWorktree } from "@/workspaces/create"
import { createSessionInbox, inboxArchived, type InboxEntry } from "@/shell/titlebar/inbox-model"
import { BulkArchiveDialog } from "./bulk-archive-dialog"
import { StatusMark } from "./session-status-mark"
import { deliveryFrom, playDeliveryFlight, playUndoDrop } from "./envelope-flight"
import { LIST, ROW, SECTION } from "./sidebar-tokens"
import { ReplicaPrimaryFooter, ReplicaPrimaryNav, useNewSessionDraft } from "./primary-nav"
import { createdFrom, creatorName, playBranchGrowth } from "./session-branch"
import { replicaRow } from "./overlay"
const RECENT_GROUP = "replica-sidebar-recent"

/** Pinned sessions and project rows are their own sortable containers, so each group numbers its own indexes. */
const PINNED_GROUP = "replica-sidebar-pinned"
const PROJECT_GROUP = "replica-sidebar-projects"

/**
 * One project folder in the workspace tree: the sessions that sit under it, plus the server and directory its
 * actions run against. A session row reads both from its own entry; a folder spans entries, so they are settled
 * when the folder is built.
 */
type ReplicaProjectGroup = {
  key: string
  name: string
  entries: InboxEntry[]
  /** Whether any session in the folder is pinned, which is why an emptied folder leaves the tree. */
  pinned: boolean
  server: ServerConnection.Key
  conn: ServerConnection.Any
  directory: string
  /** The project record a rename writes to. A session whose project has not synced yet has none. */
  project: LocalProject | undefined
}

/** One container per project: a session's index counts inside its own project, which is what its DOM order shows. */
const projectSessionGroup = (key: string) => `${RECENT_GROUP}:${key}`

/** The workspace actions: 24px targets, so the three sit quietly in the toolbar above the session list. */
const HEAD_BUTTON =
  "flex size-6 shrink-0 items-center justify-center rounded-[var(--radius-control)] text-[var(--color-icon-secondary)] transition-colors hover:bg-[var(--color-hover)] hover:text-[var(--color-icon-primary)] data-[state=pressed]:bg-[var(--color-selected)] data-[state=pressed]:text-[var(--color-icon-primary)]"

/**
 * Sessions opened in this window. `time.viewed` cannot answer "has this been opened": the server records a view only
 * once the session has a completed execution newer than the last viewed one, so a freshly created session stays
 * unviewed after it is opened. Clearing on reload is harmless because the creation chip only plays on the event.
 */
const openedSessions = new Set<string>()

/** The order a drag leaves the recent list and the project list in; pinned order lives in the pin list itself. */
const SidebarSessionOrder = Persistence.struct({
  recent: Persistence.array(Schema.String),
  projects: Persistence.array(Schema.String),
})

/**
 * The index the pointer is over inside one sortable group, read from the rows' real layout. dnd-kit's `source.index`
 * only follows the pointer while its collision check fires: a fast drag, or a list update that resets the optimistic
 * move, leaves it where the drag started and the row drops back in place. The carried row is skipped so its own rect
 * cannot stand in for the slot it is looking for.
 */
function pointerLandingIndex(group: string, sourceKey: string, y: number) {
  const rows = [...document.querySelectorAll(`[data-sortable-key][data-sortable-group="${group}"]`)]
    .filter((row) => row.closest('[data-slot="replica-sidebar"]'))
    .filter((row) => row.getAttribute("data-sortable-key") !== sourceKey)
  const at = rows.findIndex((row) => {
    const rect = row.getBoundingClientRect()
    return y < rect.top + rect.height / 2
  })
  return at === -1 ? rows.length : at
}

/**
 * The navigation column of the workbench: the window bar's left segment sits directly above it and carries the
 * traffic lights and the collapse control, so the column starts with the product mark.
 */
export function ReplicaSidebar() {
  return (
    <aside data-slot="replica-sidebar" data-ui="navigation-sidebar" className="flex min-h-0 flex-col">
      <ReplicaSidebarBrand />

      <ReplicaNewSessionButton />

      <ReplicaPrimaryNav />

      <ConversationNav />

      <ReplicaPrimaryFooter />
    </aside>
  )
}

/** The product mark, sitting under the window controls where the brand belongs. */
function ReplicaSidebarBrand() {
  const language = useLanguage()
  return (
    <div data-slot="replica-sidebar-brand" className="mb-3 flex h-8 shrink-0 items-center gap-2 px-4">
      <img
        src="/assets/product-mark.png"
        alt=""
        aria-hidden="true"
        width="20"
        height="20"
        className="size-5 shrink-0"
      />
      <span className="min-w-0 truncate text-[13px] leading-5 font-[500] tracking-[-0.01em] text-[var(--color-text-primary)]">
        {language.t("replica.rail.product")}
      </span>
      <span className="shrink-0 rounded-full px-1.5 text-[12px] leading-[18px] text-[var(--color-text-tertiary)] shadow-[inset_0_0_0_0.5px_var(--color-border)]">
        {language.t("replica.rail.preview")}
      </span>
    </div>
  )
}

/**
 * The primary action: a filled, inverted button so starting a conversation is the one obvious move on the column.
 * Its overlay carries the contrast hover and press washes, which lighten a dark fill and dim a light one.
 */
function ReplicaNewSessionButton() {
  const language = useLanguage()
  const newSession = useNewSessionDraft()
  return (
    <button
      type="button"
      data-replica-control
      data-slot="replica-new-session"
      aria-label={language.t("replica.rail.newSession")}
      className="group relative mx-2 mb-3 flex h-9 shrink-0 items-center justify-center gap-1.5 overflow-hidden rounded-[var(--radius-card)] bg-[var(--v2-background-bg-inverse)] px-2 text-[13px] leading-5 font-[500] text-[var(--v2-text-text-inverse)] focus-visible:outline-none focus-visible:shadow-[inset_0_0_0_2px_var(--v2-border-border-base)]"
      onClick={() => newSession()}
    >
      <span
        aria-hidden="true"
        className="absolute inset-0 bg-[var(--v2-overlay-simple-overlay-contrast-hover)] opacity-0 transition-opacity group-hover:opacity-100 group-active:bg-[var(--v2-overlay-simple-overlay-contrast-pressed)] group-active:opacity-100"
      />
      <Icon name="plus" className="relative size-4 shrink-0" />
      <span className="relative min-w-0 truncate">{language.t("replica.rail.newSession")}</span>
    </button>
  )
}

/**
 * The home destination: pinned conversations, then recent ones, each row carrying its project's icon. Rows sit
 * 2px apart so a selected background never reads as one continuous block.
 */
/** One session row: click opens it, double-click on the title renames it in place, right-click shows its actions. */
function SessionRow(props: {
  entry: Accessor<InboxEntry>
  active: Accessor<boolean>
  group: string
  index: number
  onOpen: (entry: InboxEntry) => void
  onArchive: (entry: InboxEntry) => void
  onDelete: (entry: InboxEntry) => void
  /** Opens the bulk-archive picker over every session in the workspace, not just this row's. */
  onBulkArchive: () => void
  /** Whether a row from another project may land here, which moves the session into this project. */
  crossProject?: boolean
  /** The edge of this row the insertion line sits on, while a drag is over it. */
  dropEdge?: Accessor<"start" | "end" | undefined>
}) {
  const language = useLanguage()
  const pins = usePinnedSessions()
  const platform = usePlatform()
  const copySessionID = useCopySessionID()
  const settings = useSettingsSurface()
  const dialog = useDialog()
  const navigate = useNavigate()

  // The row is the sortable element itself: dnd-kit refuses a drag that starts on a row's own pressed
  // button when that button is only a descendant of a different element.
  const sortable = useSortable({
    id: props.entry().key,
    index: props.index,
    group: props.group,
    data: {
      group: props.group,
    },
    accept: (source) => {
      const group = String(source.data?.group ?? "")
      if (group === props.group) return true

      // A project folder takes conversations from its siblings; pinned rows keep their own section.
      return !!props.crossProject && group.startsWith(`${RECENT_GROUP}:`)
    },
  })
  const nativeMenu = !!platform.showContextMenu
  const [renaming, setRenaming] = useState(false)
  const label = useRef<HTMLSpanElement | null>(null)
  const project = () => props.entry().ctx.projects.forSession(props.entry().session)

  /** An archived row is kept visible only so it can be unarchived, so it never reopens the conversation. */
  const archived = () => inboxArchived(props.entry())
  const creator = () => createdFrom(props.entry().session.metadata)

  // Keeping the origin on the row itself leaves it readable after the chip has faded, even across reloads.
  const createdByTitle = () => {
    const by = creator()
    if (!by) return undefined
    const name = creatorName(props.entry().ctx.data.session.get(by)?.title, by)
    if (!name) return undefined
    return language.t("replica.session.createdBy", {
      title: name,
    })
  }
  useEffect(() => {
    if (props.active()) openedSessions.add(props.entry().session.id)
  }, [])
  const openProjectSettings = () => {
    const current = project()
    if (!current) return
    settings.openProject({
      server: props.entry().server,
      project: current.worktree,
    })
  }
  useEffect(() => {
    const node = label.current
    if (!node || renaming) return
    node.textContent = sessionLabel(props.entry().session)
  }, [renaming, props.entry])
  const startRename = () => {
    const node = label.current
    if (renaming || !node) return
    node.textContent = sessionLabel(props.entry().session)
    setRenaming(true)
    requestAnimationFrame(() => {
      node.focus()
      const range = document.createRange()
      range.selectNodeContents(node)
      const selection = window.getSelection()
      selection?.removeAllRanges()
      selection?.addRange(range)
    })
  }
  const beginRename = (event: React.MouseEvent<HTMLSpanElement>) => {
    event.preventDefault()
    event.stopPropagation()
    startRename()
  }
  const commit = async (save: boolean) => {
    if (!renaming) return
    const entry = props.entry()
    const original = sessionLabel(entry.session)
    const node = label.current
    const next = (node?.textContent ?? "").trim()
    setRenaming(false)
    if (node) node.textContent = original
    if (!save || !next || next === original) return
    const ctx = entry.ctx
    const id = entry.session.id
    await ctx.sdk.api.session
      .update({
        sessionID: id,
        title: next,
      })
      .then(() => {
        ctx.data.session.remember({
          ...(ctx.data.session.get(id) ?? entry.session),
          title: next,
        })
        // A rename advances time.updated server-side, so re-read the canonical record.
        ctx.data.session.invalidate(id)
        void ctx.data.session.sync(id).catch(() => undefined)
      })
      .catch(() => undefined)
  }

  // A branch conversation starts in its own worktree of the project rather than on a draft page: the user asked for a
  // separate checkout, so open a real session there and report a failed creation instead of leaving a blank draft.
  const createBranch = async () => {
    const entry = props.entry()
    const directory = entry.session.location.directory
    const root =
      entry.ctx.data.location.info({
        directory,
      })?.project.canonical ?? directory
    try {
      const created = await createWorktree({
        api: entry.ctx.sdk.api,
        data: entry.ctx.data,
        directory: root,
      })
      const session = entry.ctx.data.session.create({
        location: {
          directory: created,
        },
        model: entry.session.model,
        agent: entry.session.agent,
      })
      await session.request
      navigate(sessionHref(entry.server, session.id))
    } catch (cause: unknown) {
      showToast({
        title: language.t("common.requestFailed"),
        description: cause instanceof Error ? cause.message : String(cause),
      })
    }
  }

  // Desktop draws the platform menu; only the web build needs the in-app one.
  const showNativeMenu = async (position: { x: number; y: number }) => {
    const show = platform.showContextMenu
    if (!show) return
    const entry = props.entry()
    const session = entry.session
    const pinned = pins.isPinned(session.id)
    const chosen = await show(
      [
        {
          id: "rename",
          label: language.t("common.rename"),
          accelerator: "Alt+CmdOrCtrl+R",
          icon: "rename",
        },
        {
          id: "pin",
          label: pinned ? language.t("common.unpin") : language.t("common.pin"),
          accelerator: "Alt+CmdOrCtrl+P",
          icon: pinned ? "unpin" : "pin",
        },
        // No unread state for a row yet; the entry stays as the placeholder the native menu shape expects.
        {
          id: "markUnread",
          label: language.t("common.markUnread"),
          accelerator: "Shift+CmdOrCtrl+U",
          icon: "markUnread",
          enabled: false,
        },
        {
          id: "sessionSettings",
          label: language.t("session.settings.menu"),
          icon: "settings",
        },
        {
          id: "projectSettings",
          label: language.t("project.settings.menu"),
          icon: "project",
        },
        {
          type: "separator",
        },
        // A branch is a new draft on a fresh worktree of the same directory, so the conversation continues there.
        {
          id: "createBranch",
          label: language.t("common.createBranch"),
          icon: "branch",
        },
        {
          type: "separator",
        },
        {
          id: "copy",
          label: language.t("common.copy"),
          icon: "copy",
          submenu: [
            {
              id: "copyID",
              label: language.t("command.session.copyID"),
            },
          ],
        },
        // Placeholder until a session can open in a second window.
        {
          id: "openInNewWindow",
          label: language.t("common.openInNewWindow"),
          icon: "newWindow",
          enabled: false,
        },
        {
          type: "separator",
        },
        {
          id: "archive",
          label: session.time.archived !== undefined ? language.t("common.unarchive") : language.t("common.archive"),
          icon: "archive",
        },
        {
          id: "bulkArchive",
          label: `${language.t("replica.session.bulkArchive")}…`,
          icon: "archive",
        },
        {
          type: "separator",
        },
        {
          id: "delete",
          label: `${language.t("common.delete")}…`,
          icon: "delete",
        },
      ],
      position,
    )
    if (chosen === "pin") pins.toggle(session.id)
    else if (chosen === "rename") startRename()
    else if (chosen === "copyID") void copySessionID(session.id)
    else if (chosen === "sessionSettings")
      dialog.show(() => <SessionSettingsDialog server={entry.server} session={entry.session} />)
    else if (chosen === "projectSettings") openProjectSettings()
    else if (chosen === "createBranch") void createBranch()
    else if (chosen === "archive") props.onArchive(entry)
    else if (chosen === "bulkArchive") props.onBulkArchive()
    else if (chosen === "delete") props.onDelete(props.entry())
  }
  useEffect(() => {
    if (!renaming) return
    const node = label.current
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target
      if (!(target instanceof Node)) return
      if (node?.contains(target)) return
      // A pointer that lands before the editor took focus belongs to whatever is still closing, not to
      // an outside click on the editor.
      if (document.activeElement !== node) return
      void commit(true)
    }
    document.addEventListener("pointerdown", onPointerDown, { capture: true })
    return () => document.removeEventListener("pointerdown", onPointerDown, { capture: true })
  }, [renaming])
  return (
    <Menu.Context>
      <Menu.Context.Trigger
        as="div"
        ref={sortable.ref}
        data-slot="replica-row"
        data-ui="sidebar-row"
        data-session-server={props.entry().server}
        data-session-id={props.entry().session.id}
        data-state={props.active() ? "pressed" : undefined}
        data-sortable-key={props.entry().key}
        data-sortable-group={props.group}
        data-dragging={sortable.isDragging ? "" : undefined}
        data-drop-target={props.dropEdge?.()}
        data-renaming={renaming ? "" : undefined}
        data-archived={archived() ? "" : undefined}
        title={createdByTitle()}
        role="button"
        tabIndex={renaming ? undefined : 0}
        className={clsx(
          ROW,
          "outline-none focus-visible:[box-shadow:inset_0_0_0_1px_var(--color-icon-secondary)]",
          { "cursor-default": archived() },
        )}
        onClick={() => {
          if (renaming || archived()) return
          props.onOpen(props.entry())
        }}
        onContextMenu={(event) => {
          if (!nativeMenu) return
          event.preventDefault()
          void showNativeMenu({
            x: event.clientX,
            y: event.clientY,
          })
        }}
        onKeyDown={(event: React.KeyboardEvent<HTMLDivElement>) => {
          if (renaming || archived() || event.key !== "Enter") return
          event.preventDefault()
          props.onOpen(props.entry())
        }}
      >
        <Icon name="bubble-5" className="size-4 shrink-0 text-[var(--color-icon-secondary)]" />
        <span
          ref={label}
          data-slot="replica-row-title"
          dir="auto"
          className={clsx("min-w-0 flex-1 outline-none", {
            truncate: !renaming,
            "cursor-text select-text": renaming,
            "text-[var(--color-text-tertiary)]": archived(),
          })}
          contentEditable={renaming ? "plaintext-only" : undefined}
          onDoubleClick={beginRename}
          onKeyDown={(event) => {
            if (!renaming) return
            event.stopPropagation()
            if (event.key === "Enter") {
              event.preventDefault()
              void commit(true)
              return
            }
            if (event.key !== "Escape") return
            event.preventDefault()
            void commit(false)
          }}
          onBlur={() => {
            // Losing the window (a native menu closing, another app taking focus) is not the user leaving
            // the editor; keep it open so the rename survives.
            if (!document.hasFocus()) return
            void commit(true)
          }}
          onPointerDown={(event) => {
            if (renaming) event.stopPropagation()
          }}
          onClick={(event) => {
            if (!renaming) return
            event.preventDefault()
            event.stopPropagation()
          }}
        />
        <StatusMark status={props.entry().status} />
      </Menu.Context.Trigger>
      {createPortal(
        <Menu.Context.Content
          onCloseAutoFocus={(event) => {
            if (renaming) event.preventDefault()
          }}
        >
          <Menu.Group>
            <Menu.GroupLabel>{language.t("menu.group.organize")}</Menu.GroupLabel>
            <Menu.Item onSelect={() => pins.toggle(props.entry().session.id)}>
              {pins.isPinned(props.entry().session.id) ? language.t("common.unpin") : language.t("common.pin")}
            </Menu.Item>
            <Menu.Item onSelect={startRename}>{language.t("common.rename")}</Menu.Item>
            <Menu.Item onSelect={() => props.onArchive(props.entry())}>
              {props.entry().session.time.archived !== undefined
                ? language.t("common.unarchive")
                : language.t("common.archive")}
            </Menu.Item>
            <Menu.Item onSelect={props.onBulkArchive}>{`${language.t("replica.session.bulkArchive")}…`}</Menu.Item>
          </Menu.Group>
          <Menu.Separator />
          <Menu.Group>
            <Menu.GroupLabel>{language.t("menu.group.copyExport")}</Menu.GroupLabel>
            <SessionMenuCopyID sessionID={props.entry().session.id} />
          </Menu.Group>
          <Menu.Separator />
          <Menu.Group>
            <Menu.GroupLabel>{language.t("menu.group.danger")}</Menu.GroupLabel>
            <Menu.Item data-variant="critical" onSelect={() => props.onDelete(props.entry())}>
              {language.t("common.delete")}…
            </Menu.Item>
          </Menu.Group>
        </Menu.Context.Content>,
        document.body,
      )}
    </Menu.Context>
  )
}

/**
 * One project row: a fold button that is also the project's sortable handle. The folder icon brightens when the
 * project holds the open session, so the tree and the conversation it came from stay connected. Right-click offers the
 * same actions a conversation row offers its session, so the folder is a way into the project rather than a dead label,
 * and a rename edits the label where it stands.
 */
function ProjectRow(props: {
  project: Accessor<ReplicaProjectGroup>
  index: number
  active: Accessor<boolean>
  folded: Accessor<boolean>
  onToggle: () => void
  dropEdge: Accessor<"start" | "end" | undefined>
  actions: ReturnType<typeof createProjectActions>
}) {
  const language = useLanguage()
  const platform = usePlatform()
  const global = useGlobal()
  const renameProject = useRenameProject()
  const copyPath = useCopyText({
    title: language.t("toast.project.copyPath.failed.title"),
    description: language.t("toast.project.copyPath.failed.description"),
  })
  const sortable = useSortable({
    get id() {
      return `project:${props.project().key}`
    },
    get index() {
      return props.index
    },
    get group() {
      return PROJECT_GROUP
    },
    get data() {
      return {
        group: PROJECT_GROUP,
      }
    },
    accept: (source) => source.data?.group === PROJECT_GROUP,
  })
  const nativeMenu = () => !!platform.showContextMenu
  const group = () => props.project()

  /** The folder the project's sessions share: every action here runs against it. */
  const directory = () => group().directory

  // A folder on another machine has no place here to open, so that row leaves the menu entirely.
  const canReveal = () => props.actions.canReveal(group().conn)
  const revealLabel = () =>
    language.t(fileManagerApp(platform.platform === "desktop" ? (platform.os ?? "unknown") : "unknown").actionLabel)

  // A folder the server has not reported yet still takes a name: the write falls back to the local record of it.
  const target = (): LocalProject =>
    group().project ?? {
      worktree: directory(),
    }
  const [renaming, setRenaming] = useState(false)
  const [draft, setDraft] = useState("")
  const [saving, setSaving] = useState(false)
  const row = useRef<HTMLDivElement | null>(null)
  // One identity for the row's ref. React calls a ref again with `null` whenever the callback it was given last
  // commit is not the one it renders now, so a fresh arrow per render detached the row and re-attached it; dnd-kit's
  // `ref` writes its reactive element on every attach, which re-rendered the row again and never settled.
  const attachRow = useCallback(
    (element: HTMLDivElement | null) => {
      row.current = element
      sortable.ref(element)
    },
    [sortable.ref],
  )
  const input = useRef<HTMLInputElement | null>(null)
  const startRename = () => {
    if (renaming) return
    setDraft(group().name)
    setRenaming(true)
    requestAnimationFrame(() => {
      input.current?.focus()
      input.current?.select()
    })
  }
  const endRename = () => {
    setRenaming(false)
    setSaving(false)
    requestAnimationFrame(() => row.current?.focus())
  }
  const commitRename = async () => {
    if (saving) return
    const name = draft.trim()
    const ctx = global.serverCtx(group().server)

    // Nothing to write, or nothing changed: the label simply goes back to standing still.
    if (!name || name === group().name || !ctx) {
      endRename()
      return
    }
    setSaving(true)

    // A failed write keeps the field open with the name in it, so a retry is a keystroke instead of a menu dive.
    if (await renameProject(ctx, target(), name)) endRename()
    else setSaving(false)
  }

  // Desktop draws the platform menu; only the web build needs the in-app one.
  const showNativeMenu = async (position: { x: number; y: number }) => {
    const show = platform.showContextMenu
    if (!show) return
    const conn = group().conn

    // Every row carries a glyph: a menu where only some items have one reads as a list with holes in it.
    const chosen = await show(
      [
        {
          id: "newSession",
          label: language.t("command.session.new"),
          icon: "newSession",
        },
        {
          type: "separator",
        },
        {
          id: "rename",
          label: language.t("common.rename"),
          icon: "rename",
        },
        {
          id: "fold",
          label: language.t(props.folded() ? "replica.project.unfold" : "replica.project.fold"),
          icon: props.folded() ? "unfold" : "fold",
        },
        {
          type: "separator",
        },
        {
          id: "copyPath",
          label: language.t("session.location.copyPath"),
          icon: "copy",
        },
        ...(canReveal()
          ? [
              {
                id: "reveal",
                label: revealLabel(),
                icon: "reveal",
              },
            ]
          : []),
        {
          type: "separator",
        },
        {
          id: "settings",
          label: `${language.t("project.settings.menu")}…`,
          icon: "project",
        },
      ],
      position,
    )
    if (chosen === "newSession") props.actions.openNewSession(conn, directory())
    else if (chosen === "rename") startRename()
    else if (chosen === "fold") props.onToggle()
    else if (chosen === "copyPath") void copyPath(directory())
    else if (chosen === "reveal") props.actions.reveal(conn, target())
    else if (chosen === "settings") props.actions.edit(conn, target())
  }
  return (
    <Menu.Context>
      <Menu.Context.Trigger
        as="div"
        data-replica-control
        ref={attachRow}
        data-slot="replica-project-row"
        data-state={props.active() ? "active" : undefined}
        data-sortable-key={`project:${props.project().key}`}
        data-sortable-group={PROJECT_GROUP}
        data-dragging={sortable.isDragging ? "" : undefined}
        data-drop-target={props.dropEdge()}
        aria-expanded={!props.folded()}
        role="button"
        tabIndex={renaming ? undefined : 0}
        className={`${ROW} outline-none focus-visible:[box-shadow:inset_0_0_0_1px_var(--color-icon-secondary)]`}
        onClick={() => {
          if (renaming) return
          props.onToggle()
        }}
        onContextMenu={(event) => {
          if (!nativeMenu) return
          event.preventDefault()
          void showNativeMenu({
            x: event.clientX,
            y: event.clientY,
          })
        }}
        onKeyDown={(event: React.KeyboardEvent<HTMLDivElement>) => {
          if (renaming || event.key !== "Enter") return
          event.preventDefault()
          props.onToggle()
        }}
      >
        <Icon name={props.folded() ? "folder" : "folder-open"} className="replica-project-icon size-4 shrink-0" />
        {!renaming ? (
          <span data-slot="replica-project-name" className="min-w-0 flex-1 truncate">
            {props.project().name}
          </span>
        ) : (
          <InlineInput
            ref={input}
            data-slot="replica-project-name-input"
            aria-label={language.t("common.rename")}
            dir="auto"
            value={draft}
            disabled={saving}
            className="min-w-0 flex-1"
            onInput={(event) => setDraft(event.currentTarget.value)}
            onKeyDown={(event) => {
              event.stopPropagation()
              if (event.nativeEvent.isComposing || event.keyCode === 229) return
              if (event.key === "Enter") {
                event.preventDefault()
                void commitRename()
                return
              }
              if (event.key !== "Escape") return
              event.preventDefault()
              endRename()
            }}
            onPointerDown={(event) => {
              if (renaming) event.stopPropagation()
            }}
            onClick={(event) => {
              event.preventDefault()
              event.stopPropagation()
            }}
            onBlur={() => {
              // Escape already closed the field; the blur that follows it is the row taking focus back, not the
              // user leaving the name to keep. A menu closing takes focus with it, and that is not a leave either.
              if (!renaming || !document.hasFocus()) return
              void commitRename()
            }}
          />
        )}
        <Icon
          name="chevron-down"
          size="small"
          className="replica-project-chevron shrink-0 text-[var(--color-icon-secondary)]"
        />
      </Menu.Context.Trigger>
      {createPortal(
        <Menu.Context.Content
          onCloseAutoFocus={(event) => {
            if (renaming) event.preventDefault()
          }}
        >
          <Menu.Group>
            <Menu.GroupLabel>{language.t("menu.group.open")}</Menu.GroupLabel>
            <Menu.Item onSelect={() => props.actions.openNewSession(group().conn, directory())}>
              {language.t("command.session.new")}
            </Menu.Item>
          </Menu.Group>
          <Menu.Separator />
          <Menu.Group>
            <Menu.GroupLabel>{language.t("menu.group.organize")}</Menu.GroupLabel>
            <Menu.Item onSelect={startRename}>{language.t("common.rename")}</Menu.Item>
            <Menu.Item onSelect={props.onToggle}>
              {language.t(props.folded() ? "replica.project.unfold" : "replica.project.fold")}
            </Menu.Item>
          </Menu.Group>
          <Menu.Separator />
          <Menu.Group>
            <Menu.GroupLabel>{language.t("menu.group.copyExport")}</Menu.GroupLabel>
            <Menu.Item onSelect={() => void copyPath(directory())}>{language.t("session.location.copyPath")}</Menu.Item>
            {canReveal() && (
              <Menu.Item onSelect={() => props.actions.reveal(group().conn, target())}>{revealLabel()}</Menu.Item>
            )}
          </Menu.Group>
          <Menu.Separator />
          <Menu.Group>
            <Menu.GroupLabel>{language.t("menu.group.settings")}</Menu.GroupLabel>
            <Menu.Item onSelect={() => props.actions.edit(group().conn, target())}>
              {language.t("project.settings.menu")}…
            </Menu.Item>
          </Menu.Group>
        </Menu.Context.Content>,
        document.body,
      )}
    </Menu.Context>
  )
}
function ConversationNav() {
  const language = useLanguage()
  const tabs = useTabs()
  const layout = useLayout()
  const global = useGlobal()
  const inbox = createSessionInbox({
    archived: true,
  })
  const pins = usePinnedSessions()
  const dialog = useDialog()
  const pickDirectory = useDirectoryPicker()

  // The folder menu runs the same actions the home project list does, so the sidebar asks that module for them once
  // and hands the result to every row rather than rebuilding it per row.
  const projectActions = createProjectActions()
  const openSearch = () =>
    void import("@/shell/commands/session-search").then(({ DialogSessionSearch }) =>
      dialog.show(() => <DialogSessionSearch />),
    )
  const addProject = () => {
    const conn = global.servers.list()[0]
    if (!conn) return
    const key = ServerConnection.key(conn)
    const ctx = global.serverCtx(key)
    if (!ctx) return
    pickDirectory({
      server: conn,
      title: language.t("command.project.open"),
      multiple: true,
      onSelect: (result) => void addProjects(ctx, homeProjectDirectories(result)),
    })
  }

  // A cross-session delivery sends a letter from the sender's row to the recipient's. Only `deliver` stamps the
  // envelope into the payload, so a person's own prompt never triggers it.
  // One subscription per server, each made in the effect rather than in a hook called inside the loop: a hook in a
  // loop is a different hook count per render, which React rejects outright.
  useEffect(() => {
    const cleanups = global.servers.list().flatMap((conn) => {
      const server = ServerConnection.key(conn)
      const ctx = global.serverCtx(server)
      if (!ctx) return []
      return [
        ctx.data.on("session.inbox.enqueued", (event) => {
          if (event.data.item.type !== "user") return
          const from = deliveryFrom(event.data.item.payload.metadata)
          if (!from) return
          // The recipient row arrives with this event, so measure the rows after the list has rendered.
          requestAnimationFrame(() =>
            requestAnimationFrame(() => playDeliveryFlight(server, from, event.data.sessionID)),
          )
        }),
        // A created session grows out of the row that made it. The event arrives before the new row renders, so the
        // two frames below let the list settle and give the branch somewhere to land.
        ctx.data.on("session.created", (event) => {
          const by = createdFrom(event.data.metadata)

          // A session the person made themselves has no creator to name, so it simply appears.
          if (!by) return
          const target = event.data.sessionID

          // A row that is already open carries its own activity; a creation cue would read as stale news.
          if (openedSessions.has(target)) return

          // The list paints the new row from a later refresh than this event, so it can take seconds to
          // arrive. Poll for it: drawing into a row that does not exist yet paints nothing at all.
          const started = performance.now()
          const draw = () => {
            if (replicaRow(server, target)) {
              playBranchGrowth(server, by, target)
              return
            }
            if (performance.now() - started > 10000) return
            setTimeout(draw, 50)
          }
          draw()
        }),
      ]
    })
    return () => cleanups.forEach((cleanup) => cleanup())
  }, [])

  // A withdrawal has no flight. The target row stamps itself and names the sender at its trailing edge. One undo
  // can cancel several items; the count aggregates them so the stamp plays once.
  // The pending stamps outlive a render, so they sit in a ref; the subscriptions are made in one effect, not in a
  // hook per server.
  const voidBatches = useRef(new Map<string, {
    count: number
    timer: ReturnType<typeof setTimeout>
  }>())
  useEffect(() => {
    const batches = voidBatches.current
    const cleanups = global.servers.list().flatMap((conn) => {
      const server = ServerConnection.key(conn)
      const ctx = global.serverCtx(server)
      if (!ctx) return []
      return [ctx.data.on("session.inbox.cancelled", (event) => {
        const by = event.data.by

        // A local removal in the target is not a cross-session withdrawal, so nothing is stamped.
        if (!by) return
        const target = event.data.sessionID
        const key = `${server}|${target}|${by}`
        const batch = batches.get(key)
        const count = (batch?.count ?? 0) + 1
        if (batch) clearTimeout(batch.timer)
        const timer = setTimeout(() => batches.delete(key), 1500)
        batches.set(key, {
          count,
          timer,
        })
        requestAnimationFrame(() => requestAnimationFrame(() => playUndoDrop(server, target, by, count)))
      })]
    })
    return () => {
      cleanups.forEach((cleanup) => cleanup())
      for (const batch of batches.values()) clearTimeout(batch.timer)
      batches.clear()
    }
  }, [])
  const [order, setOrder] = usePersisted(Persist.global("replica.sidebar.sessions"), SidebarSessionOrder, {
    recent: [],
    projects: [],
  })

  // The workspace head's archive toggle: archived rows stay out of the list until the user asks to see them.
  const [showArchived, setShowArchived] = useState(false)

  // Where the insertion line goes while a row is being dragged. dnd-kit reports the dragged row itself as the
  // operation target, so the slot comes from the pointer: the row stack under it, minus the row being carried.
  const [dropSlot, setDropSlot] = useState<
    | {
        key: string
        edge: "start" | "end"
      }
    | undefined
  >()

  // The index the visible slot was last computed for: a pointer move that does not resolve another index keeps the
  // frame as it is instead of reading the list's layout again.
  let lastSlotIndex = ""
  const slotEdge = (key: string) => (dropSlot?.key === key ? dropSlot.edge : undefined)

  // Pinned sessions live in their own section above the tree, in pin order, so pinning reads as a promotion instead
  // of a badge. The project tree leaves them out of its rows.
  const pinnedIDs = () => new Set(pins.ids())

  // A dragged order wins for the sessions it lists. A session that arrives afterwards joins the top in creation
  // order, so sending a message never reorders the list under the pointer.
  const recent = (() => {
    // Archiving keeps the session in the local store, so the row leaves the list until the archive toggle asks for it.
    const list = inbox.entries.filter((entry) => showArchived || !inboxArchived(entry))
    const byID = new Map(list.map((entry) => [entry.session.id, entry]))
    const ranked = new Set(order.recent)
    const fresh = list
      .filter((entry) => !ranked.has(entry.session.id))
      .toSorted(
        (a, b) =>
          b.session.time.created - a.session.time.created ||
          (a.session.id < b.session.id ? -1 : a.session.id > b.session.id ? 1 : 0),
      )
    // Every loaded entry is listed; the sidebar scrolls instead of hiding the tail behind a fixed count.
    const ordered = [...fresh, ...order.recent.flatMap((id) => byID.get(id) ?? [])]
    const route = layout.route
    const currentID = route.type === "session" ? route.sessionId : undefined

    // The open session stays reachable even when it is older than the fetched index.
    if (currentID && !ordered.some((entry) => entry.session.id === currentID)) {
      const current = byID.get(currentID)
      if (current) ordered.push(current)
    }
    return ordered
  })()

  /** Pinned rows in pin order; a pin whose session has not loaded yet simply has no row. */
  const pinnedEntries = (() => {
    const byID = new Map(recent.map((entry) => [entry.session.id, entry]))
    return pins.ids().flatMap((id) => byID.get(id) ?? [])
  })()

  /**
   * The recent list read as a project tree: one folder row per project with its sessions underneath. A project the
   * user dragged keeps that position; the rest follow the list itself, so the project that spoke last stays on top.
   * Pinned sessions are lifted into their own section, and a group left empty by that lift is dropped. A session
   * whose latest run finished waits at the top of its project, so completion reads as "ready to look at".
   */
  const projectGroups = (() => {
    const groups = new Map<string, ReplicaProjectGroup>()
    for (const entry of recent) {
      const project = entry.ctx.projects.forSession(entry.session)
      const directory = project?.worktree ?? entry.session.location.directory
      const key = project?.id ?? directory
      const name = project
        ? displayName(project)
        : directory
            .replace(/[\\/]+$/, "")
            .split(/[\\/]/)
            .pop() || key
      const group = groups.get(key)
      if (group) {
        group.entries.push(entry)
        continue
      }
      groups.set(key, {
        key,
        name,
        entries: [entry],
        pinned: false,
        server: entry.server,
        conn: entry.conn,
        directory,
        project,
      })
    }
    const pinned = pinnedIDs()
    const ranked = order.projects
    const rank = (key: string) => {
      const index = ranked.indexOf(key)
      return index === -1 ? ranked.length : index
    }
    return [...groups.values()]
      .flatMap((group) => {
        const marked = group.entries.some((entry) => pinned.has(entry.session.id))
        const entries = promoteAwaitingReview(
          group.entries.filter((entry) => !pinned.has(entry.session.id)),
          (entry) => entry.session,
        )
        if (entries.length === 0) return []
        return [
          {
            ...group,
            entries,
            pinned: marked,
          },
        ]
      })
      .toSorted((a, b) => rank(a.key) - rank(b.key))
  })()

  // Rows leave the list through its top and bottom edges, so fade them there rather than cutting them off. The fade
  // shows only on the edges the list can actually scroll, which the row count and the scroll position decide.
  const [list, setList] = useState<HTMLDivElement | undefined>(undefined)
  const updateFades = (element: HTMLDivElement | undefined) => {
    if (!element) return
    element.toggleAttribute("data-fade-top", element.scrollTop > 0)
    element.toggleAttribute("data-fade-bottom", element.scrollHeight - element.scrollTop - element.clientHeight > 1)
  }
  const rowCount = pinnedEntries.length + projectGroups.length
  useEffect(() => {
    updateFades(list)
  }, [rowCount, list])

  // A folded project stays folded while the list re-sorts underneath, because the key is the project, not the row.
  const [foldedProjects, setFoldedProjects] = useState<ReadonlySet<string>>(new Set())
  const toggleProject = (key: string) => {
    setFoldedProjects((current) => {
      const next = new Set(current)
      if (next.has(key)) next.delete(key)
      else next.add(key)
      return next
    })
  }
  const currentTab = (() => {
    const route = layout.route
    if (route.type === "session") return tabs.sessionTab(route.server, route.sessionId)
    if (route.type === "draft")
      return tabs.store.find((item) => item.type === "draft" && item.draftID === route.draftID)
    return undefined
  })()
  const active = (entry: InboxEntry) => {
    const tab = currentTab
    return !!tab && tab.type === "session" && tab.server === entry.server && tab.sessionId === entry.session.id
  }

  /** The project that holds the open session, so its folder can brighten without tinting the whole tree. */
  const activeProjectKeys = (() => {
    const keys = new Set<string>()
    const tab = currentTab
    if (!tab || tab.type !== "session") return keys
    const entry = recent.find((item) => item.server === tab.server && item.session.id === tab.sessionId)
    if (!entry) return keys
    const project = entry.ctx.projects.forSession(entry.session)
    keys.add(project?.id ?? project?.worktree ?? entry.session.location.directory)
    return keys
  })()
  const open = (entry: InboxEntry) => {
    const directory = entry.ctx.projects.forSession(entry.session)?.worktree ?? entry.session.location.directory
    inbox.open(entry)
    entry.ctx.projects.touch(directory)
  }
  const archive = (entry: InboxEntry) => {
    if (inboxArchived(entry)) {
      void inbox.unarchive(entry)
      return
    }
    void inbox.archive(entry)
  }

  // Bulk archiving runs through the same one-row path, so every picked session moves its cached row and closes its
  // tabs exactly the way the row menu would. The picker sees a snapshot taken here: the live list re-sorts on every
  // activity tick and sheds archived rows, which would shuffle the checkboxes under the pointer.
  const bulkArchive = () => {
    const snapshot = [...inbox.entries]
    dialog.show(() => (
      <BulkArchiveDialog
        entries={snapshot}
        onConfirm={(selected) => selected.forEach((entry) => void inbox.archive(entry))}
      />
    ))
  }
  const confirmDelete = (entry: InboxEntry) => {
    const ids = sessionTreeIDs(entry.ctx.data.session.list(), entry.session.id)
    void dialog.show(() => (
      <Dialog fit>
        <DialogHeader hideClose>
          <DialogTitleGroup
            title={language.t("session.delete.title")}
            description={language.t("session.delete.confirm", {
              name: sessionLabel(entry.session),
            })}
          />
        </DialogHeader>
        <DialogFooter>
          <Button variant="neutral" autoFocus onClick={() => dialog.close()}>
            {language.t("common.cancel")}
          </Button>
          <Button
            variant="danger"
            onClick={() => {
              dialog.close()
              pins.remove(ids)
              void inbox.remove(entry)
            }}
          >
            {language.t("session.delete.button")}
          </Button>
        </DialogFooter>
      </Dialog>
    ))
  }
  return (
    <>
      <div
        ref={setList as React.Ref<HTMLDivElement>}
        data-slot="replica-sidebar-scroll"
        className="mt-2 min-h-0 flex-1 overflow-y-auto px-2 pb-3"
        onScroll={(event) => {
          const element = event.currentTarget
          updateFades(element)
          // Start the next page before the list runs out, so scrolling never stops at an empty edge.
          if (element.scrollHeight - element.scrollTop - element.clientHeight > 320) return
          void inbox.loadMore()
        }}
      >
        <div data-slot="replica-workspace-head" className="flex h-7 items-center justify-end pe-1">
          <div className="flex items-center gap-0.5">
            <Tooltip placement="top" value={language.t("replica.workspace.search")}>
              <button
                type="button"
                data-replica-control
                aria-label={language.t("replica.workspace.search")}
                className={HEAD_BUTTON}
                onClick={openSearch}
              >
                <Icon name="magnifying-glass" size="small" />
              </button>
            </Tooltip>
            <Tooltip
              placement="top"
              value={language.t(showArchived ? "replica.workspace.archive.hide" : "replica.workspace.archive.show")}
            >
              <button
                type="button"
                data-replica-control
                data-state={showArchived ? "pressed" : undefined}
                aria-pressed={showArchived}
                aria-label={language.t(
                  showArchived ? "replica.workspace.archive.hide" : "replica.workspace.archive.show",
                )}
                className={HEAD_BUTTON}
                onClick={() => setShowArchived((value) => !value)}
              >
                <Icon name="archive-box" size="small" />
              </button>
            </Tooltip>
            <Tooltip placement="top" value={language.t("replica.workspace.newProject")}>
              <button
                type="button"
                data-replica-control
                aria-label={language.t("replica.workspace.newProject")}
                className={HEAD_BUTTON}
                onClick={addProject}
              >
                <Icon name="folder-plus" size="small" />
              </button>
            </Tooltip>
          </div>
        </div>
        <DragDropProvider
          sensors={(defaults) => [
            ...defaults.filter((sensor) => sensor !== PointerSensor),
            PointerSensor.configure({
              activationConstraints: [
                new PointerActivationConstraints.Distance({
                  value: 4,
                }),
              ],
              // A row is a button (a project folder) or holds the session's own click target, and the sensor's
              // default guard refuses a drag that starts on one of those. The whole row is the handle here.
              preventActivation: () => false,
            }),
          ]}
          modifiers={[
            RestrictToVerticalAxis,
            RestrictToElement.configure({
              element: () => list ?? null,
            }),
          ]}
          plugins={(defaults) => [
            ...defaults.filter((plugin) => plugin !== Accessibility),
            Feedback.configure({
              dropAnimation: null,
            }),
          ]}
          onDragMove={(event) => {
            const source = event.operation.source
            if (!isSortable(source)) {
              lastSlotIndex = ""
              return setDropSlot(undefined)
            }
            const { index, initialIndex } = source
            const sourceGroup = String(source.data?.group ?? "")
            const droppable = event.operation.target
            // The carried row joins the group it hovers, so `source.group` names the list the line belongs to; the
            // target row only fills in while dnd-kit has not moved the row yet.
            const group = String(
              source.group ??
                (
                  droppable?.data as
                    | {
                        group?: string
                      }
                    | undefined
                )?.group ??
                sourceGroup,
            )
            const crossGroup = group !== sourceGroup
            const slot = `${group}:${index}`

            // Every pointer move would otherwise read the layout of the whole list again; the slot only moves when
            // dnd-kit resolves another index. The group belongs in the key so a pointer crossing into another
            // project's list cannot reuse the slot it left behind.
            if (slot === lastSlotIndex) return
            lastSlotIndex = slot
            if (!crossGroup && index === initialIndex) return setDropSlot(undefined)
            const y = event.operation.position.current.y

            // dnd-kit already resolves the slot the row would take, which is the only answer that matches where the
            // drop lands. Project rows sit far apart because each one owns a session list, so their geometry cannot
            // stand in for the index the way two adjacent rows can.
            // The feedback plugin's placeholder is a copy of the row and lives in the same list, so it never counts.
            const seen = new Set<string>()
            const rows = [...document.querySelectorAll(`[data-sortable-group="${group}"]`)]
              .filter((row) => row.closest('[data-slot="replica-sidebar"]'))
              .filter((row) => !row.hasAttribute("data-dnd-placeholder"))
              .filter((row) => {
                const key = row.getAttribute("data-sortable-key")
                if (!key || seen.has(key)) return false
                seen.add(key)
                return true
              })
            if (rows.length === 0) return setDropSlot(undefined)

            // A pointer carried into another project's list must not light a slot in the one it came from.
            const top = Math.min(...rows.map((row) => row.getBoundingClientRect().top))
            const bottom = Math.max(...rows.map((row) => row.getBoundingClientRect().bottom))
            if (y < top - 4 || y > bottom + 4) return setDropSlot(undefined)

            // A drop past the last row resolves to the slot after it, which is the last row's end edge.
            const row = rows[Math.min(index, rows.length - 1)]
            const key = row?.getAttribute("data-sortable-key")
            if (!key) return setDropSlot(undefined)

            // The carried row is not part of the destination list, so its index can sit one past the last row,
            // and only the pointer's side of that row says which edge the line belongs to.
            if (crossGroup) {
              const rect = row.getBoundingClientRect()
              return setDropSlot({
                key,
                edge: index >= rows.length || y > rect.top + rect.height / 2 ? "end" : "start",
              })
            }
            setDropSlot({
              key,
              edge: index > initialIndex ? "end" : "start",
            })
          }}
          onDragEnd={(event) => {
            const source = event.operation.source
            lastSlotIndex = ""
            setDropSlot(undefined)
            if (event.canceled || !isSortable(source)) return
            const sourceGroup = String(source.data?.group ?? "")
            // dnd-kit moves the carried row into the destination group before the drop settles, so `source.group`
            // names the group it lands in.
            const group = String(source.group ?? sourceGroup)
            // `source.index` only follows the pointer while dnd-kit's collision check fires. A fast drag, or a list
            // update that resets the optimistic move, leaves it at the index the drag started on, which would drop
            // the row back in place even though it was carried elsewhere. The pointer's side of each row's midline is
            // what the user saw, so it decides the landing when dnd-kit reports no move.
            const landing =
              source.index === source.initialIndex
                ? pointerLandingIndex(group, String(source.id), event.operation.position.current.y)
                : source.index

            // A conversation dropped into another project's list moves into that folder: the server changes the
            // session's directory and records the switch, so the agent learns its working directory changed.
            if (group !== sourceGroup) {
              const entry = inbox.byKey.get(String(source.id))
              const target = projectGroups.find((item) => projectSessionGroup(item.key) === group)
              if (!sourceGroup.startsWith(`${RECENT_GROUP}:`) || !entry || !target) return

              // Place the arrival where it was dropped so the folder does not reshuffle once the change lands.
              // `landing` already counts the carried row at its destination, so it matches the list without it.
              const ids = target.entries.map((item) => item.session.id)
              const at = Math.max(0, Math.min(landing, ids.length))
              const moved = [...ids.slice(0, at), entry.session.id, ...ids.slice(at)]
              const current = recent.map((item) => item.session.id)
              const slots = current.flatMap((id, index) => (ids.includes(id) ? [index] : []))
              const next = [...current]
              slots.forEach((slot, index) => (next[slot] = moved[index]))
              setOrder("recent", next)
              void inbox.relocate(entry, {
                directory: target.directory,
                projectID: target.project?.id,
              })
              return
            }
            if (source.initialIndex === landing) return
            if (group === PROJECT_GROUP) {
              setOrder(
                "projects",
                arrayMove(
                  projectGroups.map((item) => item.key),
                  source.initialIndex,
                  landing,
                ),
              )
              return
            }
            if (group === PINNED_GROUP) {
              pins.reorder(
                arrayMove(
                  pinnedEntries.map((entry) => entry.session.id),
                  source.initialIndex,
                  landing,
                ),
              )
              return
            }
            const projectKey = group.startsWith(`${RECENT_GROUP}:`) ? group.slice(RECENT_GROUP.length + 1) : undefined
            if (projectKey !== undefined) {
              // A project reorders inside itself. Its slots in the whole list keep their places, so a drag in one
              // project never moves a row in another, and the pinned section keeps its own order.
              const entries = projectGroups.find((item) => item.key === projectKey)?.entries
              if (!entries) return
              const ids = entries.map((entry) => entry.session.id)
              const moved = arrayMove(ids, source.initialIndex, landing)
              const current = recent.map((entry) => entry.session.id)
              const slots = current.flatMap((id, index) => (ids.includes(id) ? [index] : []))
              const next = [...current]
              slots.forEach((slot, index) => (next[slot] = moved[index]))
              setOrder("recent", next)
              return
            }
            if (group !== RECENT_GROUP) return
            setOrder(
              "recent",
              arrayMove(
                recent.map((entry) => entry.session.id),
                source.initialIndex,
                landing,
              ),
            )
          }}
        >
          {pinnedEntries.length > 0 && (
            <div className="flex flex-col gap-[2px]">
              <h3 className={SECTION}>{language.t("replica.workspace.pinned")}</h3>
              <div className={LIST}>
                {pinnedEntries.map((entry, index) => (
                  <SessionRow
                      key={entry.key}
                      entry={() => entry}
                      active={() => active(entry)}
                      group={PINNED_GROUP}
                      index={index}
                      onOpen={open}
                      onArchive={archive}
                      onDelete={confirmDelete}
                      onBulkArchive={bulkArchive}
                      dropEdge={() => slotEdge(entry.key)}
                    />
                ))}
              </div>
            </div>
          )}
          {projectGroups.length > 0 && (
            <div
              className={clsx("flex flex-col gap-[2px]", {
                "mt-3": pinnedEntries.length > 0,
              })}
            >
              <h3 className={SECTION}>{language.t("replica.workspace.name")}</h3>
              {projectGroups.map((group, index) => (
                <div className="flex flex-col" key={group.key}>
                  <ProjectRow
                    project={() => group}
                    index={index}
                    active={() => activeProjectKeys.has(group.key)}
                    folded={() => foldedProjects.has(group.key)}
                    onToggle={() => toggleProject(group.key)}
                    dropEdge={() => slotEdge(`project:${group.key}`)}
                    actions={projectActions}
                  />
                  {/* The sessions fold open by grid rows, so the column grows instead of the list appearing at once. */}
                  <div className="replica-project-sessions" data-collapsed={foldedProjects.has(group.key)}>
                    <div className={`${LIST} ps-3 min-h-0 overflow-hidden`}>
                      {group.entries.map((entry, sessionIndex) => (
                        <SessionRow
                          key={entry.key}
                          entry={() => entry}
                          active={() => active(entry)}
                          group={projectSessionGroup(group.key)}
                          index={sessionIndex}
                          crossProject
                          onOpen={open}
                          onArchive={archive}
                          onDelete={confirmDelete}
                          onBulkArchive={bulkArchive}
                          dropEdge={() => slotEdge(entry.key)}
                        />
                      ))}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
          {pinnedEntries.length === 0 && projectGroups.length === 0 && (
            <p className="px-1 py-2 text-[13px] leading-5 text-[var(--color-text-tertiary)]">
              {language.t(showArchived ? "replica.workspace.archive.empty" : "replica.project.empty")}
            </p>
          )}
        </DragDropProvider>
      </div>
    </>
  )
}
