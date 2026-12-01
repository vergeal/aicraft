/** @jsxImportSource react */
import { clsx } from "clsx"
import { useEffect, useRef, useState } from "react"
import { Schema } from "effect"
import { DragDropProvider, PointerSensor } from "@dnd-kit/react"
import { isSortable } from "@dnd-kit/react/sortable"
import { Accessibility, Feedback, PointerActivationConstraints } from "@dnd-kit/dom"
import { RestrictToVerticalAxis } from "@dnd-kit/abstract/modifiers"
import { RestrictToElement } from "@dnd-kit/dom/modifiers"
import { Button } from "@aicraft/ui/button"
import { useDialog } from "@aicraft/ui/context/dialog"
import { Dialog, DialogFooter, DialogHeader, DialogTitleGroup } from "@aicraft/ui/dialog"
import { Icon } from "@aicraft/ui/icon"
import { Tooltip } from "@aicraft/ui/tooltip"
import { displayName } from "@aicraft/ui/project-avatar"
import { useLanguage } from "@/runtime/i18n/language"
import { ServerConnection } from "@/runtime/server/registry"
import { useGlobal } from "@/runtime/server/runtime"
import { Persistence } from "@/runtime/persistence/schema"
import { Persist, usePersisted } from "@/runtime/persistence/storage"
import { arrayMove } from "@/runtime/array-move"
import { usePinnedSessions } from "@/session/pins"
import { sessionLabel } from "@/session/title"
import { sessionTreeIDs } from "@/session/requests/session-request-tree"
import { useTabs } from "@/shell/tabs/tabs"
import { useLayout } from "@/shell/state/layout"
import { homeProjectDirectories, promoteAwaitingReview } from "@/shell/layout/helpers"
import { addProjects } from "@/home/projects/add"
import { createProjectActions } from "@/home/projects/actions"
import { useDirectoryPicker } from "@/workspaces/selection/picker"
import { createSessionInbox, inboxArchived, type InboxEntry } from "@/shell/titlebar/inbox-model"
import { BulkArchiveDialog } from "./bulk-archive-dialog"
import { deliveryFrom, playDeliveryFlight, playUndoDrop } from "./envelope-flight"
import { LIST, SECTION } from "./sidebar-tokens"
import { ReplicaPrimaryFooter, ReplicaPrimaryNav, useNewSessionDraft } from "./primary-nav"
import { createdFrom, playBranchGrowth } from "./session-branch"
import { replicaRow } from "./overlay"
import { SessionRow, ProjectRow } from "./session-rows"
import { PROJECT_GROUP, RECENT_GROUP, openedSessions, type ReplicaProjectGroup } from "./sidebar-shared"

const PINNED_GROUP = "replica-sidebar-pinned"

const projectSessionGroup = (key: string) => `${RECENT_GROUP}:${key}`

const HEAD_BUTTON =
  "flex size-6 shrink-0 items-center justify-center rounded-[var(--radius-control)] text-[var(--color-icon-secondary)] transition-colors hover:bg-[var(--color-hover)] hover:text-[var(--color-icon-primary)] data-[state=pressed]:bg-[var(--color-selected)] data-[state=pressed]:text-[var(--color-icon-primary)]"

const SidebarSessionOrder = Persistence.struct({
  recent: Persistence.array(Schema.String),
  projects: Persistence.array(Schema.String),
})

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
              name: sessionLabel(entry.session, language.t),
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
        ref={(element) => setList(element ?? undefined)}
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
            // SAFETY: sortable rows carry `{ group }` in dnd-kit's `data`; reading that one field is the whole contract.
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

