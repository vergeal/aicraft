/** @jsxImportSource react */
import { createPortal } from "react-dom"
import { clsx } from "clsx"
import { useCallback, useEffect, useRef, useState } from "react"
import { Accessor } from "@aicraft/ui/react"
import { useNavigate } from "react-router"
import { useSortable } from "@dnd-kit/react/sortable"
import { useDialog } from "@aicraft/ui/context/dialog"
import { Menu } from "@aicraft/ui/menu"
import { Icon } from "@aicraft/ui/icon"
import { InlineInput } from "@aicraft/ui/inline-input"
import { useLanguage } from "@/runtime/i18n/language"
import { useGlobal } from "@/runtime/server/runtime"
import { usePlatform } from "@/runtime/platform/platform"
import { useSettingsSurface } from "@/settings/surface"
import { usePinnedSessions } from "@/session/pins"
import { sessionLabel } from "@/session/title"
import { SessionMenuCopyID, useCopySessionID, useCopyText } from "@/session/menu-items"
import { SessionSettingsDialog } from "@/session/settings-dialog"
import { showToast } from "@/shell/notifications/toast"
import { sessionHref } from "@/shell/routes/session"
import { createWorktree } from "@/workspaces/create"
import { createProjectActions } from "@/home/projects/actions"
import { fileManagerApp } from "@/home/projects/file-manager"
import { useRenameProject } from "@/home/projects/rename"
import type { LocalProject } from "@/shell/state/layout"
import { inboxArchived, type InboxEntry } from "@/shell/titlebar/inbox-model"
import { createdFrom, creatorName } from "./session-branch"
import { StatusMark } from "./session-status-mark"
import { ROW } from "./sidebar-tokens"
import { PROJECT_GROUP, RECENT_GROUP, openedSessions, type ReplicaProjectGroup } from "./sidebar-shared"

/** One session row: click opens it, double-click on the title renames it in place, right-click shows its actions. */
export function SessionRow(props: {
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
    node.textContent = sessionLabel(props.entry().session, language.t)
  }, [renaming, props.entry])

  const startRename = () => {
    const node = label.current

    if (renaming || !node) return
    node.textContent = sessionLabel(props.entry().session, language.t)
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
    const original = sessionLabel(entry.session, language.t)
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
export function ProjectRow(props: {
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
