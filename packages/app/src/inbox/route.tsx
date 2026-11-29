/** @jsxImportSource react */
import { Button } from "@aicraft/ui/button"
import { Icon } from "@aicraft/ui/icon"
import { Loader } from "@aicraft/ui/loader"
import { useNavigate } from "react-router"
import { useMemo } from "react"
import { useInbox } from "@/inbox/context"
import { inboxItemIcon } from "@/inbox/filters"
import type { InboxItem } from "@/inbox/model"
import { useLanguage } from "@/runtime/i18n/language"
import { useLayout } from "@/shell/state/layout"
import { getRelativeTime } from "@/shell/time"
import { createModuleSearch, ModuleGroup, ModuleHeader, ModulePage, ModuleSearch } from "@/shell/module-page"
import { InboxDetail } from "./detail"
import { PluginInboxDetail } from "./plugin-detail"
const STATUS_LABELS = {
  pending: "inbox.detail.status.pending",
  failed: "inbox.detail.status.failed",
  done: "inbox.detail.status.done",
} as const

/**
 * The inbox workspace: one fused page. State groups replace the filter row, and each card opens its decision and
 * actions in place instead of sending the user to a detail pane.
 */
export function InboxScreen() {
  const language = useLanguage()
  const navigate = useNavigate()
  const inbox = useInbox()
  const layout = useLayout()
  const search = createModuleSearch()
  const [doneCollapsed, setDoneCollapsed] = createSignal(false)
  const expanded = () => layout.destination.inbox.selected()
  const toggle = (item: InboxItem) => {
    const current = expanded()
    layout.destination.inbox.setSelected(current === item.key ? undefined : item.key)
    if (current !== item.key) inbox.markSeen(item)
  }
  const needle = () => search.query().trim().toLocaleLowerCase()
  const matches = (item: InboxItem) => {
    if (!needle()) return true
    return `${item.title}\n${item.summary}\n${item.source.name ?? ""}`.toLocaleLowerCase().includes(needle())
  }
  const pending = useMemo(
    () =>
      inbox
        .items()
        .filter((item) => item.status !== "done")
        .filter(matches),
    [],
  )
  const done = useMemo(
    () =>
      inbox
        .items()
        .filter((item) => item.status === "done")
        .filter(matches),
    [],
  )
  const unread = useMemo(() => inbox.items().filter((item) => inbox.unread(item)).length, [])
  const results = useMemo(() => [...pending, ...done], [pending, done])
  const follow = (item: InboxItem) => {
    switch (item.source.type) {
      case "session":
        inbox.openSession(item)
        break
      case "schedule":
        navigate("/scheduled")
        break
      case "knowledge":
        navigate("/knowledge")
        break
    }
  }
  const card = (item: InboxItem) => (
    <article className="module-card" data-open={expanded() === item.key ? "" : undefined}>
      <button
        type="button"
        className="module-card-head"
        aria-expanded={expanded() === item.key}
        onClick={() => toggle(item)}
      >
        <span className="module-card-glyph" data-tone={item.status}>
          <Icon name={inboxItemIcon(item)} size="small" />
        </span>
        <span className="module-card-title">
          <strong className="truncate">{item.title}</strong>
          <span className="module-card-meta">
            {item.source.name && (
              <>
                <span className="truncate">{item.source.name}</span>
                <span className="sep" aria-hidden="true" />
              </>
            )}
            <span>{getRelativeTime(new Date(item.createdAt).toISOString(), language.t)}</span>
            <span className="sep" aria-hidden="true" />
            <span>{language.t(STATUS_LABELS[item.status])}</span>
            {inbox.unread(item) && (
              <span className="size-1.5 rounded-full bg-[var(--color-accent-blue)]" aria-hidden="true" />
            )}
          </span>
        </span>
        <Icon name="chevron-down" size="small" className="module-card-trail" />
      </button>

      {expanded() === item.key && (
        <div className="module-card-body">
          {item.source.type === "plugin" ? (
            inbox.pluginRecord(item) ? (
              <PluginInboxDetail record={inbox.pluginRecord(item)} onDelete={() => inbox.remove(item)} />
            ) : (
              <div className="flex items-center justify-center py-4">
                <Loader className="text-[var(--color-icon-secondary)]" />
              </div>
            )
          ) : (
            <InboxDetail item={item} inbox={inbox} onOpen={() => follow(item)} />
          )}
        </div>
      )}
    </article>
  )
  return (
    <ModulePage label={language.t("inbox.title")}>
      <ModuleHeader
        title={language.t("inbox.title")}
        count={
          pending.length > 0
            ? language.plural("inbox.pending", pending.length, {
                count: pending.length,
              })
            : undefined
        }
        description={language.t("inbox.description")}
        actions={
          <>
            <Button
              size="small"
              variant="ghost-muted"
              icon="magnifying-glass"
              aria-label={language.t("replica.nav.search")}
              onClick={search.show}
            />
            <Button
              size="small"
              variant="ghost-muted"
              disabled={unread === 0}
              onClick={() => inbox.markAllSeen(inbox.items())}
            >
              {language.t("replica.nav.markAllRead")}
            </Button>
          </>
        }
      />

      {inbox.items().length > 0 ? (
        <>
          {pending.length > 0 && (
            <ModuleGroup title={language.t("inbox.filter.pending")} count={pending.length}>
              {pending.map((item) => card)}
            </ModuleGroup>
          )}
          {done.length > 0 && (
            <ModuleGroup
              title={language.t("inbox.filter.done")}
              count={done.length}
              collapsed={doneCollapsed}
              onToggle={() => setDoneCollapsed(!doneCollapsed)}
            >
              {done.map((item) => card)}
            </ModuleGroup>
          )}
        </>
      ) : (
        <div className="flex flex-col items-center justify-center gap-2 py-16 text-center">
          <span className="flex size-10 items-center justify-center rounded-[var(--radius-card)] bg-v2-background-bg-layer-02 text-v2-text-text-faint">
            <Icon name="notifications" />
          </span>
          <p className="text-[13px] leading-5 font-medium">{language.t("inbox.empty")}</p>
          <p className="max-w-80 text-[12px] leading-[var(--line-height-base)] text-v2-text-text-muted">
            {language.t("inbox.empty.hint")}
          </p>
        </div>
      )}

      <ModuleSearch
        state={search}
        label={language.t("replica.nav.search")}
        placeholder={language.t("inbox.search.placeholder")}
        hint={
          needle()
            ? results.length
              ? language.plural("inbox.search.results", results.length, {
                  count: results.length,
                })
              : undefined
            : undefined
        }
      >
        {results.length > 0 ? (
          results.map((item) => (
            <button
              type="button"
              className="module-search-hit"
              onClick={() => {
                if (doneCollapsed && item.status === "done") setDoneCollapsed(false)
                layout.destination.inbox.setSelected(item.key)
                inbox.markSeen(item)
                search.close()
              }}
            >
              <Icon name={inboxItemIcon(item)} size="small" />
              <span className="module-search-hit-label">{item.title}</span>
              <span className="text-[12px] text-v2-text-text-faint">{language.t(STATUS_LABELS[item.status])}</span>
            </button>
          ))
        ) : (
          <p className="module-search-empty">{language.t("inbox.search.empty")}</p>
        )}
      </ModuleSearch>
    </ModulePage>
  )
}
