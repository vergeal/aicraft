/** @jsxImportSource react */
import { Button } from "@aicraft/ui/button"
import { useEffect } from "react"
import { createStore } from "@aicraft/ui/state"
import { useStoreOnce, useStoreValue } from "@aicraft/ui/state/react"
import { createSetStore } from "@/runtime/persistence/set-store"
import { InboxSessionCard, InboxSessionList } from "./inbox"
import type { InboxStatus } from "./inbox-model"
import { useLanguage } from "@/runtime/i18n/language"
const now = Date.UTC(2026, 10, 3, 12)
const titles = [
  "Tooltip status on latest dev",
  "Cross-platform synchronization",
  "User feedback analysis",
  "Add button component",
  "Investigate synchronization across distributed sessions and remote worktrees",
  "Review keyboard navigation",
]
function SessionListStory(props: {
  currentCount: number
  needsCount: number
  unreadCount: number
  recentCount: number
  workingCount: number
  archived: boolean
  workingExpanded: boolean
  selectedSession: string
  width: number
  height: number
  currentArchived: boolean
  neverRun: boolean
}) {
  const language = useLanguage()
  // Once per component: a store created in the body would be replaced on every render and lose the story's state.
  const stateStore = useStoreOnce(() =>
    createStore({
      selected: props.selectedSession,
      expanded: props.workingExpanded,
      archived: props.archived,
      removed: new Array<string>(),
      action: "",
      recentExpanded: false,
    }),
  )
  // Subscribed, not read: the story renders `state.recentExpanded` and the `removed` list.
  const state = useStoreValue(stateStore)
  const setState = createSetStore(stateStore)
  useEffect(() => setState("selected", props.selectedSession), [])
  useEffect(() => setState("expanded", props.workingExpanded), [])
  useEffect(() => setState("archived", props.archived), [])
  const sessions = (section: "current" | "needs" | "unread" | "recent" | "working", count: number) =>
    Array.from(
      {
        length: count,
      },
      (_, index) => {
        const status = (): InboxStatus => {
          if (section === "current") return "ready"
          if (section === "working") return "working"
          if (section === "needs") return index % 2 === 0 ? "approval" : "input"
          if (section === "unread") return index % 2 === 0 ? "done" : "failed"
          return "ready"
        }
        return {
          id: `${section}-${index}`,
          index,
          status: status(),
          title:
            props.neverRun && section === "recent" && index === 0
              ? "New session — never run"
              : (titles[index % titles.length] ?? ""),
        }
      },
    ).filter((session) => !state.removed.includes(session.id))
  // Derived every render: the session rows read the store's `removed` list and the counts come from props.
  const current = sessions("current", props.currentCount)
  const needs = sessions("needs", props.needsCount)
  const recent = sessions("recent", props.recentCount)
  const unread = sessions("unread", props.unreadCount)
  const visibleRecent = state.recentExpanded ? recent : recent.slice(0, 10)
  const working = sessions("working", props.workingCount)
  const remove = (id: string, action: string) => {
    setState("removed", (removed: string[]) => [...removed, id])
    setState("action", action)
  }
  const rows = (list: typeof recent) => (
    <>
      {list.map((session) => (
      <InboxSessionCard
        project={{
          id: session.index % 3 === 2 ? "lab-port-ui" : "lab-aicraft",
          name: session.index % 3 === 2 ? "port-ui" : "opencode",
          worktree: "/workspace/aicraft",
          icon: {
            color: session.index % 3 === 2 ? "purple" : "blue",
          },
        }}
        directory={session.index % 2 === 0 ? "/workspace/aicraft/worktrees/tooltip-status" : "/workspace/aicraft"}
        title={session.title}
        status={session.status}
        selected={state.selected === session.id}
        archived={props.currentArchived && session.id.startsWith("current-")}
        server={session.index % 3 === 2 ? "Build server · build.example.internal" : undefined}
        branch={session.index % 4 === 3 ? undefined : "dev"}
        worktree={session.index % 2 === 0}
        now={now}
        since={now - (session.index + 1) * 7 * 60_000}
        onOpen={() => setState("selected", session.id)}
        onArchive={() => {
          remove(session.id, `Archived ${session.title}`)
          setState("archived", true)
        }}
        onUnarchive={() => setState("action", `Unarchived ${session.title}`)}
        onDelete={() => remove(session.id, `Deleted ${session.title}`)}
      />
      ))}
    </>
  )
  const sections = [
    {
      id: "needs",
      get label() {
        return language.t("sidebar.inbox.section.needsAttention")
      },
      get count() {
        return needs.length
      },
      rows: () => rows(needs),
    },
    {
      id: "unread",
      get label() {
        return language.t("sidebar.inbox.section.unread")
      },
      get count() {
        return unread.length
      },
      rows: () => rows(unread),
    },
    {
      id: "recent",
      get label() {
        return language.t("sidebar.inbox.section.recent")
      },
      get count() {
        return visibleRecent.length
      },
      rows: () => rows(visibleRecent),
      more: () =>
        recent.length > 10 ? (
          <Button
            variant="ghost-muted"
            size="normal"
            className="w-full justify-start px-2"
            aria-expanded={state.recentExpanded}
            onClick={() => setState("recentExpanded", !state.recentExpanded)}
          >
            {language.t(state.recentExpanded ? "sidebar.inbox.showLess" : "sidebar.inbox.showMore")}
          </Button>
        ) : (
          <></>
        ),
    },
  ]
  return (
    <div className="flex flex-col gap-3">
      <div
        className="flex min-h-0 flex-col overflow-hidden rounded-[6px] bg-v2-background-bg-deep py-2 ps-[11px] pe-[3px]"
        style={{
          width: `${props.width}px`,
          height: `${props.height}px`,
        }}
      >
        <InboxSessionList
          current={{
            get count() {
              return current.length
            },
            rows: () => <>{rows(current)}</>,
          }}
          sections={sections}
          archived={state.archived}
          working={{
            get count() {
              return working.length
            },
            rows: () => <>{rows(working)}</>,
            get expanded() {
              return state.expanded
            },
            onToggle: () => setState("expanded", !state.expanded),
          }}
          onArchived={() => setState("action", "Archived sessions requested (local story only)")}
        />
      </div>
      <div className="flex items-center gap-3 text-[12px] leading-4 text-v2-text-text-muted">
        <Button
          variant="ghost-muted"
          size="small"
          onClick={() =>
            setState({
              selected: props.selectedSession,
              expanded: props.workingExpanded,
              archived: props.archived,
              removed: [],
              action: "",
              recentExpanded: false,
            })
          }
        >
          Reset list
        </Button>
        <span aria-live="polite">{state.action}</span>
      </div>
      <span className="max-w-[360px] text-[12px] leading-4 text-v2-text-text-muted">
        Click to select; right-click to archive or delete. Working collapses. All actions stay local to this story.
      </span>
    </div>
  )
}
export default {
  title: "App/Inbox/Session lists",
  id: "app-inbox-session-lists",
  render: SessionListStory,
  args: {
    currentCount: 0,
    needsCount: 2,
    unreadCount: 2,
    recentCount: 6,
    workingCount: 2,
    archived: true,
    workingExpanded: true,
    selectedSession: "recent-1",
    width: 280,
    height: 640,
    currentArchived: false,
    neverRun: false,
  },
  argTypes: {
    currentCount: {
      control: {
        type: "range",
        min: 0,
        max: 1,
        step: 1,
      },
    },
    needsCount: {
      control: {
        type: "range",
        min: 0,
        max: 12,
        step: 1,
      },
    },
    unreadCount: {
      control: {
        type: "range",
        min: 0,
        max: 20,
        step: 1,
      },
    },
    recentCount: {
      control: {
        type: "range",
        min: 0,
        max: 20,
        step: 1,
      },
    },
    workingCount: {
      control: {
        type: "range",
        min: 0,
        max: 12,
        step: 1,
      },
    },
    selectedSession: {
      control: "select",
      options: ["current-0", "recent-1", "recent-0", "needs-0", "working-0", "none"],
    },
    width: {
      control: {
        type: "range",
        min: 136,
        max: 640,
        step: 8,
      },
    },
    height: {
      control: {
        type: "range",
        min: 240,
        max: 900,
        step: 20,
      },
    },
  },
  parameters: {
    docs: {
      description: {
        component:
          "The production inbox list and cards with local fixtures. Click to select, collapse Working, right-click to archive or delete, and reset without touching real sessions. Archived records an action rather than opening the live search dialog.",
      },
    },
  },
}
export const Mixed = {}
export const CurrentSession = {
  args: {
    currentCount: 1,
    selectedSession: "current-0",
  },
}
export const CurrentOnly = {
  args: {
    currentCount: 1,
    needsCount: 0,
    unreadCount: 0,
    recentCount: 0,
    workingCount: 0,
    selectedSession: "current-0",
    archived: false,
  },
}
export const RecentOnly = {
  args: {
    needsCount: 0,
    unreadCount: 0,
    workingCount: 0,
  },
}
export const NeedsAttention = {
  args: {
    needsCount: 4,
    unreadCount: 0,
    recentCount: 0,
    workingCount: 0,
    archived: false,
  },
}
export const WorkingOnly = {
  args: {
    needsCount: 0,
    unreadCount: 0,
    recentCount: 0,
    workingCount: 3,
    selectedSession: "working-0",
    archived: false,
  },
}
export const WorkingCollapsed = {
  args: {
    workingExpanded: false,
    selectedSession: "working-0",
  },
}
export const Empty = {
  args: {
    needsCount: 0,
    unreadCount: 0,
    recentCount: 0,
    workingCount: 0,
    archived: false,
  },
}
export const ManyUnread = {
  args: {
    unreadCount: 14,
  },
}
export const NeverRun = {
  args: {
    neverRun: true,
  },
}
export const CurrentPastLimit = {
  args: {
    currentCount: 1,
    recentCount: 10,
    selectedSession: "current-0",
  },
}
export const ArchivedCurrent = {
  args: {
    currentCount: 1,
    currentArchived: true,
    selectedSession: "current-0",
  },
}
export const MoreRecent = {
  args: {
    recentCount: 16,
  },
}
export const Dense = {
  args: {
    needsCount: 4,
    recentCount: 10,
    workingCount: 5,
  },
}
export const Narrow = {
  args: {
    width: 136,
  },
}
export const ShortSidebar = {
  args: {
    height: 360,
  },
}
