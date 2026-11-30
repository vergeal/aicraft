/** @jsxImportSource react */
import { type JSX, type KeyboardEvent, type ReactNode, useMemo, useState } from "react"
import { useKeyed, useLatest, SearchProvider, SettingsPage, Style, type Plugin } from "@aicraft/aix/gui"
import { Memory } from "@aicraft/schema/memory"
import type definition from "./index"
import styles from "./memory.css?inline"
type Scope = Memory.Scope
type Entry = Memory.Entry

/** One plugin's memories, as the server groups them. Plugin memories never join the user's own scopes. */
type PluginGroup = {
  plugin: string
  entries: readonly Entry[]
}

/** One not-opened project's search hits, so a query reaches beyond the page currently shown. */
type CrossGroup = {
  projectID: string
  name: string
  entries: readonly Entry[]
}

/** Matches the tools' own limits, so the editor cannot build an entry they would reject or truncate. */
const MAX_TEXT = 2_000
const MAX_TAGS = 8
const MAX_TAG_LENGTH = 30
/** Below this an entry fits the two clamped lines the row shows without a "show all" action. */

const CLAMP_AT = 96
const setup: Plugin.Setup<typeof definition> = (ctx) => {
  if (!ctx.desktop) return
  ctx.add(Style, styles)

  /** The app's own server carries the plugin and its storage; a remote server has its own memories. */
  const server = () =>
    ctx.servers
      .list()
      .map((id) => ctx.servers.get(id))
      .find((item) => item?.builtin || item?.local)
  const rpc = () => server()?.client.rpc(Memory.Definition)
  const [global, setGlobal] = useState<readonly Entry[]>([])
  const [project, setProject] = useState<readonly Entry[]>([])
  const [pluginGroups, setPluginGroups] = useState<readonly PluginGroup[]>([])
  const [manualProject, setManualProject] = useState<string | null>(null)
  const [query, setQuery] = useState("")
  const [activeTag, setActiveTag] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(false)
  // setup 只运行一次（`PluginSetupHost` 用 ref 守住首渲染），所以这里必须保持访问器：Solid 里它是 `createMemo`，
  // 读取时才求值；写成常量就等于把首渲染那次结果固化下来，服务器稍后同步到的项目永远进不来。
  const projects = () => server()?.data.project.list() ?? []

  /** The routed session's project first, else the project used most recently; a pick wins while it is still listed. */
  const selected = () => {
    const available = projects()
    if (available.length === 0) return null
    const manual = manualProject
    if (manual !== null && available.some((item) => item.id === manual)) return manual
    const routed = ctx.sessions.current()?.project?.id
    return available.find((item) => item.id === routed)?.id ?? available[0]!.id
  }
  const currentProject = () => projects().find((item) => item.id === selected())
  useKeyed(
    () => server()?.id,
    () => {
      const connected = server()
      if (connected?.connected) void connected.data.project.sync().catch(() => undefined)
    },
  )

  // A settings page can open before the server syncs its projects; `projects()` re-runs the load when it does.
  let generation = 0
  const refresh = async () => {
    const client = rpc()
    if (!client) {
      setLoading(false)
      return
    }
    const projectID = selected()
    const ticket = ++generation
    setLoading(true)
    setError(false)
    try {
      const [result, plugins] = await Promise.all([
        client.list({
          projectID,
        }),
        client.plugins({}),
      ])
      if (ticket !== generation) return
      setGlobal(result.global)
      setProject(result.project)
      setPluginGroups(plugins.groups)
    } catch {
      if (ticket !== generation) return
      setError(true)
      setGlobal([])
      setProject([])
      setPluginGroups([])
    } finally {
      if (ticket === generation) {
        setLoading(false)

        // A write while a search is open changes the cross-project groups too, not just the loaded page.
        setCrossVersion((value) => value + 1)
      }
    }
  }
  useKeyed(
    () => {
      const client = rpc()
      if (!client) return
      return {
        client,
        projectID: selected(),
        projects: projects().length,
      }
    },
    () => void refresh(),
    {
      equals: (previous, next) =>
        previous?.client === next?.client &&
        previous?.projectID === next?.projectID &&
        previous?.projects === next?.projects,
    },
  )
  const hasQuery = () => query.trim().length > 0
  const filtering = () => hasQuery() || activeTag !== null
  const formatDate = (iso: string) => {
    const date = new Date(iso)
    if (Number.isNaN(date.getTime())) return ""
    return new Intl.DateTimeFormat(ctx.locale.locale(), {
      year: "numeric",
      month: "short",
      day: "numeric",
    }).format(date)
  }

  /** A memory reads by when it changed; an untouched one reads by when it was added. */
  const stamp = (entry: Entry) =>
    entry.createdAt === entry.updatedAt
      ? ctx.t("created", {
          date: formatDate(entry.createdAt),
        })
      : ctx.t("updated", {
          date: formatDate(entry.updatedAt),
        })

  /** The freshest change across the user's own memories; plugin memories do not speak for the user. */
  const latestUpdate = useMemo(
    () =>
      [...global, ...project]
        .map((entry) => entry.updatedAt)
        .sort()
        .at(-1),
    [global, project],
  )
  const relativeTime = (iso: string) => {
    const then = new Date(iso).getTime()
    if (Number.isNaN(then)) return ""
    const seconds = Math.max(1, Math.round((Date.now() - then) / 1000))
    const format = new Intl.RelativeTimeFormat(ctx.locale.locale(), {
      numeric: "always",
    })
    const steps: [Intl.RelativeTimeFormatUnit, number][] = [
      ["year", 31_536_000],
      ["month", 2_592_000],
      ["day", 86_400],
      ["hour", 3_600],
      ["minute", 60],
    ]
    const step = steps.find(([, size]) => seconds >= size)
    return step ? format.format(-Math.round(seconds / step[1]), step[0]) : format.format(-seconds, "second")
  }

  /** One line for the summary row and the dialog header: how many memories there are, and when they last changed. */
  const updatedLine = () => {
    if (loading) return ctx.t("loading")
    const total = global.length + project.length
    const time = latestUpdate
    const parts: string[] = []
    if (total > 0)
      parts.push(
        ctx.plural("summary.count", total, {
          count: total,
        }),
      )
    if (time !== undefined)
      parts.push(
        ctx.t("summary.updated", {
          time: relativeTime(time),
        }),
      )
    if (parts.length === 0) return ctx.t("summary.empty")
    return parts.join(" · ")
  }
  const matchesFilter = (entry: Entry, needle: string, tag: string | null) =>
    (tag === null || entry.tags.some((item) => item.toLowerCase() === tag)) &&
    (needle.length === 0 ||
      entry.text.toLowerCase().includes(needle) ||
      entry.tags.some((item) => item.toLowerCase().includes(needle)))
  const visible = (entries: readonly Entry[]) => {
    const needle = query.trim().toLowerCase()
    const tag = activeTag?.toLowerCase() ?? null
    return entries.filter((entry) => matchesFilter(entry, needle, tag))
  }
  const globalMatches = useMemo(() => visible(global), [global, query, activeTag])
  const projectMatches = useMemo(() => visible(project), [project, query, activeTag])
  const pluginMatches = useMemo(
    () =>
      pluginGroups
        .map((group) => ({
          plugin: group.plugin,
          entries: visible(group.entries),
        }))
        .filter((group) => group.entries.length > 0),
    [pluginGroups, query, activeTag],
  )
  const pluginCount = () => pluginMatches.reduce((sum, group) => sum + group.entries.length, 0)

  /**
   * A search reaches every project, not just the loaded page: while a filter is active the other projects are
   * fetched too and grouped by name, the same cross-project reach the command palette has. The key is a plain
   * string because `useLatest` keys by identity and the project list is rebuilt on every read; the version
   * bumps on every write, so the groups track edits and deletions made from this dialog.
   */
  const [crossVersion, setCrossVersion] = useState(0)
  const crossKey = () => {
    if (!filtering()) return
    const current = selected()
    const ids = projects().filter((item) => item.id !== current).map((item) => item.id)
    if (ids.length === 0) return
    return [query.trim().toLowerCase(), activeTag?.toLowerCase() ?? "", ids.join(","), crossVersion].join(" ")
  }
  const cross = useLatest(
    crossKey,
    (_, signal) =>
      new Promise<readonly CrossGroup[]>((resolve) => {
        // One keystroke per burst: wait for the typing to rest before hitting every project.
        const timer = setTimeout(() => {
          const client = rpc()
          if (!client) {
            resolve([])
            return
          }

          // Asynchronous, so these read outside the fetch's tracking scope; a newer key aborts this run anyway.
          const needle = query.trim().toLowerCase()
          const tag = activeTag?.toLowerCase() ?? null
          const current = selected()
          void Promise.all(
            projects()
              .filter((item) => item.id !== current)
              .map(async (item) => ({
                item,
                project: (
                  await client.list({
                    projectID: item.id,
                  })
                ).project,
              })),
          )
            .then((pages) =>
              resolve(
                pages
                  .map((page) => ({
                    projectID: page.item.id,
                    name: projectName(page.item),
                    entries: page.project.filter((entry) => matchesFilter(entry, needle, tag)),
                  }))
                  .filter((group) => group.entries.length > 0)
                  .sort((a, b) => (b.entries[0]?.updatedAt ?? "").localeCompare(a.entries[0]?.updatedAt ?? "")),
              ),
            )
            .catch(() => resolve([]))
        }, 250)
        signal.addEventListener("abort", () => {
          clearTimeout(timer)
          resolve([])
        })
      }),
  )
  const others = () => cross.latest ?? []
  const othersLoading = () => cross.loading && others().length === 0
  const crossCount = () => others().reduce((sum, group) => sum + group.entries.length, 0)
  const searchEmpty = () =>
    filtering() &&
    !loading &&
    !error &&
    globalMatches.length === 0 &&
    projectMatches.length === 0 &&
    pluginMatches.length === 0 &&
    others().length === 0
  const sectionVisible = (matches: readonly Entry[]) => !filtering() || loading || error || matches.length > 0
  const pluginsVisible = () => !filtering() || loading || error || pluginMatches.length > 0
  const clearFilters = () => {
    setQuery("")
    setActiveTag(null)
  }
  const toggleTag = (tag: string) => setActiveTag((current) => (current === tag ? null : tag))
  const projectName = (item: { name?: string; canonical: string }) => {
    if (item.name) return item.name
    const parts = item.canonical.split(/[\\/]/).filter((part) => part.length > 0)
    return parts.at(-1) ?? item.canonical
  }
  const failure = (cause: unknown) =>
    ctx.toast.show({
      title: ctx.t("failed"),
      description: cause instanceof Error ? cause.message : String(cause),
      variant: "error",
    })

  /** The new-or-edit dialog. Signals live in the component so the dialog's owner disposes them when it closes. */
  const Editor = (props: { scope: Scope; entry?: Entry; project?: string; close: () => void }) => {
    const [scope, setScope] = useState<Scope>(props.scope)
    const [text, setText] = useState(props.entry?.text ?? "")
    const [tags, setTags] = useState<string[]>(props.entry ? [...props.entry.tags] : [])
    const [draft, setDraft] = useState("")
    const [tagError, setTagError] = useState<"long" | "max" | null>(null)
    const [busy, setBusy] = useState(false)
    let tagField: HTMLInputElement | undefined
    const overLimit = () => text.length > MAX_TEXT
    const count = () => `${text.length} / ${MAX_TEXT}`
    const canSave = () => text.trim().length > 0 && !overLimit() && !busy
    const canPick = (value: Scope) => value === "global" || selected() !== null
    const tagMessage = () => {
      const problem = tagError
      if (problem === "long") return ctx.t("field.tags.error.long")
      if (problem === "max" || tags.length >= MAX_TAGS) return ctx.t("field.tags.error.max")
      return ctx.t("field.tags.limit", {
        max: MAX_TAGS,
        length: MAX_TAG_LENGTH,
      })
    }
    const scopeHint = () => {
      if (scope === "global") return ctx.t("editor.scope.global")
      const item = props.project === undefined ? currentProject() : projects().find((entry) => entry.id === props.project)
      return item
        ? ctx.t("editor.scope.project", {
            project: projectName(item),
          })
        : ctx.t("project.hint")
    }

    /** Adds one tag; false when it cannot be stored, with the reason left on the field. */
    const addTag = (raw: string) => {
      const value = raw.trim().replace(/^#/, "").trim()
      if (value.length === 0) return true
      if (value.length > MAX_TAG_LENGTH) {
        setTagError("long")
        return false
      }
      const current = tags
      if (current.some((tag) => tag.toLowerCase() === value.toLowerCase())) {
        setDraft("")
        setTagError(null)
        return true
      }
      if (current.length >= MAX_TAGS) {
        setTagError("max")
        return false
      }
      setTags([...current, value])
      setDraft("")
      setTagError(null)
      return true
    }
    const removeTag = (index: number) => setTags((current) => current.filter((_, at) => at !== index))
    const onTagKey = (event: KeyboardEvent<HTMLInputElement>) => {
      if (event.nativeEvent.isComposing) return
      const input = event.currentTarget
      if (event.key === "Enter" || event.key === "," || event.key === "，") {
        event.preventDefault()
        addTag(input.value)
        return
      }
      if (event.key === "Backspace" && input.value.length === 0 && tags.length > 0) {
        event.preventDefault()
        removeTag(tags.length - 1)
      }
    }
    const flushDraft = () => {
      const value = draft.trim()
      if (value.length === 0) return true
      return addTag(value)
    }
    const dirty = () => {
      const base = props.entry
      const value = text.trim()
      const pending = draft.trim().length > 0
      if (!base) return value.length > 0 || tags.length > 0 || pending
      return value !== base.text || tags.join("\u0000") !== base.tags.join("\u0000") || pending
    }
    const submit = async () => {
      const client = rpc()
      const value = text.trim()
      if (!client || busy || value.length === 0 || value.length > MAX_TEXT) return
      if (!flushDraft()) return
      const projectID = scope === "project" ? (props.project ?? selected()) : null
      if (scope === "project" && projectID === null) return
      setBusy(true)
      try {
        if (props.entry) {
          await client.update({
            scope: scope,
            projectID,
            id: props.entry.id,
            text: value,
            tags: tags,
          })
          props.close()
          await refresh()
          ctx.toast.show({
            title: ctx.t("saved"),
            variant: "success",
          })
        } else {
          const result = await client.save({
            scope: scope,
            projectID,
            text: value,
            tags: tags,
          })
          props.close()
          await refresh()
          ctx.toast.show({
            title: ctx.t(result.duplicate ? "saved.duplicate" : "saved"),
            variant: "success",
          })
        }
      } catch (cause) {
        failure(cause)
      } finally {
        setBusy(false)
      }
    }
    const cancel = async () => {
      if (!dirty()) return props.close()
      const confirmed = await ctx.dialogs.confirm({
        title: ctx.t("discard.title"),
        description: ctx.t("discard.description"),
        confirm: ctx.t("discard.confirm"),
        cancel: ctx.t("cancel"),
        danger: true,
      })
      if (confirmed) props.close()
    }
    const onTextKey = (event: KeyboardEvent<HTMLTextAreaElement>) => {
      if ((event.metaKey || event.ctrlKey) && event.key === "Enter") {
        event.preventDefault()
        void submit()
      }
    }
    return (
      <ctx.ui.Dialog
        title={props.entry ? ctx.t("edit") : ctx.t("new")}
        size="fit"
        footer={
          <>
            <ctx.ui.Button onClick={() => void cancel()}>
              <span>{ctx.t("cancel")}</span>
            </ctx.ui.Button>
            <ctx.ui.Button variant="contrast" busy={busy} disabled={!canSave()} onClick={() => void submit()}>
              <span>{ctx.t("save")}</span>
            </ctx.ui.Button>
          </>
        }
      >
        <div className="memory-editor">
          {!props.entry ? (
            <div className="flex items-center justify-between gap-3">
              <span className="text-13-regular text-v2-text-text-muted">{scopeHint()}</span>
              <div className="memory-scope-switch">
                {(["global", "project"] as const).map((value) => (
                  <button
                    type="button"
                    aria-pressed={scope === value}
                    disabled={!canPick(value)}
                    onClick={() => setScope(value)}
                  >
                    {ctx.t(value === "global" ? "scope.global" : "scope.project")}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <p className="memory-editor-scope">{scopeHint()}</p>
          )}

          <div className="memory-field">
            <label className="memory-field-copy">
              <span className="memory-field-label">{ctx.t("field.text")}</span>
              <textarea
                ref={(element) => {
                  if (!element) return
                  // The dialog mounts before the field is focusable; focus once it is in the document.
                  requestAnimationFrame(() => element.focus())
                }}
                className="memory-textarea"
                aria-invalid={overLimit()}
                placeholder={ctx.t("field.text.placeholder")}
                value={text}
                rows={4}
                onChange={(event) => setText(event.currentTarget.value)}
                onKeyDown={onTextKey}
              />
            </label>
            <span className="memory-field-hint">
              <span>{ctx.t("field.text.hint")}</span>
              <span className="memory-field-counter" data-over={overLimit()}>
                {count()}
              </span>
            </span>
          </div>

          <div className="memory-field">
            <span className="memory-field-label">{ctx.t("field.tags")}</span>
            <div className="memory-tag-field" onClick={() => tagField?.focus()}>
              {tags.map((tag, index) => (
                <span className="memory-tag">
                  {tag}
                  <button
                    type="button"
                    className="memory-tag-remove"
                    aria-label={ctx.t("tag.remove", {
                      tag,
                    })}
                    onClick={() => removeTag(index)}
                  >
                    <ctx.ui.Icon name="close" size="small" />
                  </button>
                </span>
              ))}
              {tags.length < MAX_TAGS && (
                <input
                  ref={(element) => {
                    if (element) tagField = element
                  }}
                  className="memory-tag-input"
                  aria-label={ctx.t("field.tags")}
                  placeholder={ctx.t(!props.entry ? "field.tags.placeholder" : "field.tags.more")}
                  value={draft}
                  onChange={(event) => {
                    setDraft(event.currentTarget.value)
                    setTagError(null)
                  }}
                  onKeyDown={onTagKey}
                />
              )}
            </div>
            <span className="memory-field-hint" data-invalid={tagError !== null || tags.length >= MAX_TAGS}>
              <span>{tagMessage()}</span>
            </span>
          </div>
        </div>
      </ctx.ui.Dialog>
    )
  }
  const openEditor = (scope: Scope, entry?: Entry, project?: string) => {
    if (scope === "project" && selected() === null && project === undefined) return
    ctx.dialogs.open((dialog) => (
      <Editor
        scope={scope}
        {...(entry === undefined
          ? {}
          : {
              entry,
            })}
        {...(project === undefined
          ? {}
          : {
              project,
            })}
        close={dialog.close}
      />
    ))
  }
  const remove = async (scope: Scope, entry: Entry, project?: string) => {
    const client = rpc()
    if (!client) return
    const confirmed = await ctx.dialogs.confirm({
      title: ctx.t("delete.title"),
      description: ctx.t("delete.description", {
        text: summary(entry),
      }),
      confirm: ctx.t("delete"),
      cancel: ctx.t("cancel"),
      danger: true,
    })
    if (!confirmed) return
    try {
      await client.remove({
        scope,
        projectID: scope === "project" ? (project ?? selected()) : null,
        id: entry.id,
      })
      await refresh()
      ctx.toast.show({
        title: ctx.t("deleted"),
        variant: "success",
      })
    } catch (cause) {
      failure(cause)
    }
  }
  const removePlugin = async (plugin: string, entry: Entry) => {
    const client = rpc()
    if (!client) return
    const confirmed = await ctx.dialogs.confirm({
      title: ctx.t("delete.title"),
      description: ctx.t("delete.description", {
        text: summary(entry),
      }),
      confirm: ctx.t("delete"),
      cancel: ctx.t("cancel"),
      danger: true,
    })
    if (!confirmed) return
    try {
      await client.removePlugin({
        plugin,
        id: entry.id,
      })
      await refresh()
      ctx.toast.show({
        title: ctx.t("deleted"),
        variant: "success",
      })
    } catch (cause) {
      failure(cause)
    }
  }
  const summary = (entry: Entry) => (entry.text.length > 72 ? `${entry.text.slice(0, 72).trimEnd()}…` : entry.text)

  /**
   * The search term marked like a command-palette hit: the first case-insensitive match in accent ink. Without an
   * active query this is the plain text.
   */
  const Highlight = (props: { text: string }) => {
    // 搜索词一改就要重新定位，命中位置是纯计算，直接求值即可。
    const hit = (() => {
      const needle = query.trim().toLowerCase()
      if (needle.length === 0) return
      const lower = props.text.toLowerCase()

      // Lower-casing some scripts changes the length, and then offsets no longer line up with the text.
      if (lower.length !== props.text.length) return
      const at = lower.indexOf(needle)
      return at === -1
        ? undefined
        : {
            at,
            end: at + needle.length,
          }
    })()
    return hit ? (
      <>
        {props.text.slice(0, hit.at)}
        <mark className="memory-match">{props.text.slice(hit.at, hit.end)}</mark>
        {props.text.slice(hit.end)}
      </>
    ) : (
      props.text
    )
  }
  const Row = (props: { scope: Scope | "plugin"; plugin?: string; project?: string; entry: Entry }) => {
    const [expanded, setExpanded] = useState(false)
    const long = () => props.entry.text.length > CLAMP_AT
    return (
      <ctx.ui.SettingsRow
        id={props.plugin ? `${props.plugin}:${props.entry.id}` : `${props.project ?? props.scope}:${props.entry.id}`}
        title={
          long() ? (
            <button
              type="button"
              className="memory-entry-text"
              data-clamped={!expanded}
              aria-expanded={expanded}
              onClick={() => setExpanded((value) => !value)}
            >
              <Highlight text={props.entry.text} />
            </button>
          ) : (
            <span className="memory-entry-text">
              <Highlight text={props.entry.text} />
            </span>
          )
        }
        description={
          <div className="memory-entry-meta">
            {props.entry.tags.length > 0 && (
              <div className="memory-tags">
                {props.entry.tags.map((tag) => (
                  <button
                    type="button"
                    className="memory-tag"
                    aria-pressed={activeTag === tag}
                    aria-label={ctx.t("tag.filter", {
                      tag,
                    })}
                    onClick={() => toggleTag(tag)}
                  >
                    {tag}
                  </button>
                ))}
              </div>
            )}
            <span className="memory-entry-time">{stamp(props.entry)}</span>
          </div>
        }
      >
        {props.scope !== "plugin" && (
          <ctx.ui.Tooltip value={<span>{ctx.t("edit")}</span>}>
            <ctx.ui.IconButton
              icon="edit"
              size="small"
              label={ctx.t("edit")}
              onClick={() => {
                if (props.scope === "plugin") return
                openEditor(props.scope, props.entry, props.project)
              }}
            />
          </ctx.ui.Tooltip>
        )}
        <ctx.ui.Tooltip value={<span>{ctx.t("delete")}</span>}>
          <ctx.ui.IconButton
            icon="outline-trash"
            size="small"
            label={ctx.t("delete")}
            onClick={() => {
              if (props.scope === "plugin") {
                if (props.plugin) void removePlugin(props.plugin, props.entry)
                return
              }
              void remove(props.scope, props.entry, props.project)
            }}
          />
        </ctx.ui.Tooltip>
      </ctx.ui.SettingsRow>
    )
  }
  const EmptyState = (props: {
    icon: "memory" | "magnifying-glass" | "warning"
    title: string
    hint: string
    action?: JSX.Element
  }) => (
    <div className="settings-project-empty-card">
      <ctx.ui.Icon name={props.icon} size="large" className="mb-1 !size-6 text-v2-icon-icon-muted" />
      <div className="text-13-medium text-v2-text-text-base">{props.title}</div>
      <div className="text-13-regular text-v2-text-text-muted">{props.hint}</div>
      {props.action && <div className="mt-4">{props.action}</div>}
    </div>
  )

  /** The dialog's first-load state: memories arrive as a book turning its pages, centered in the frame. */
  const FlipLoading = () => (
    <div className="memory-flip" role="status" aria-label={ctx.t("loading")}>
      <div className="memory-flip-book" aria-hidden="true">
        <span className="memory-flip-page" />
        <span className="memory-flip-page memory-flip-page--late" />
      </div>
      <span className="memory-flip-caption">{ctx.t("loading")}</span>
    </div>
  )
  const ErrorState = () => (
    <EmptyState
      icon="warning"
      title={ctx.t("error.title")}
      hint={ctx.t("error.hint")}
      action={
        <ctx.ui.Button variant="neutral" icon="refresh" onClick={() => void refresh()}>
          {<span>{ctx.t("error.retry")}</span>}
        </ctx.ui.Button>
      }
    />
  )
  const addButton = (scope: Scope, label: string) => (
    <ctx.ui.Button
      variant="neutral"
      size="small"
      icon="plus"
      disabled={scope === "project" && selected() === null}
      onClick={() => openEditor(scope)}
    >
      {<span>{label}</span>}
    </ctx.ui.Button>
  )
  const SectionHead = (props: { title: string; count: number; actions?: ReactNode }) => (
    <div className="flex items-center justify-between gap-3">
      <h3 className="settings-section-title">
        <span>{props.title}</span>
        <span className="settings-section-count">{props.count}</span>
      </h3>
      {props.actions && <div className="flex shrink-0 items-center gap-2">{props.actions}</div>}
    </div>
  )
  const Entries = (props: {
    scope: Scope
    entries: readonly Entry[]
    empty: string
    hint: string
    action: JSX.Element
  }) =>
    props.entries.length > 0 ? (
      <div data-component="settings-list">
        {props.entries.map((entry) => (
          <Row scope={props.scope} entry={entry} />
        ))}
      </div>
    ) : (
      <EmptyState icon="memory" title={props.empty} hint={props.hint} action={props.action} />
    )
  const SEARCH_LIMIT = 6
  const toSearchResult = (entry: Entry, scope: Scope, projectID: string | null) => ({
    id: entry.id,
    title: entry.text,
    description: [scope === "global" ? ctx.t("global") : ctx.t("project"), entry.tags.join(" · ")]
      .filter((part) => part.length > 0)
      .join(" · "),
    run() {
      // A project memory opens on its own project, so the page shows the row the user picked.
      if (projectID !== null) setManualProject(projectID)
      ctx.layout.settings("memory")
    },
  })
  ctx.add(SearchProvider, {
    id: "memories",
    icon: "memory",
    get title() {
      return ctx.t("search.title")
    },
    async search({ query, signal }) {
      const client = rpc()
      const projectID = selected()
      if (!client) return []
      const result = await client.list(
        {
          projectID,
        },
        {
          signal,
        },
      )
      const needle = query.toLocaleLowerCase()
      const matches = (entry: Entry) =>
        entry.text.toLocaleLowerCase().includes(needle) ||
        entry.tags.some((tag) => tag.toLocaleLowerCase().includes(needle))
      return [
        ...result.global.filter(matches).map((entry) => toSearchResult(entry, "global", null)),
        ...result.project.filter(matches).map((entry) => toSearchResult(entry, "project", projectID)),
      ].slice(0, SEARCH_LIMIT)
    },
  })

  /** Inside the dialog a refetch keeps the old rows; a plain loader marks the section that is refreshing. */
  const RowsLoading = () => (
    <div className="memory-section-loading">
      <ctx.ui.Loader size="small" />
    </div>
  )
  const hasAny = () => global.length > 0 || project.length > 0 || pluginGroups.length > 0

  /** The memory browser, shown in a dialog from the host's Memory page: the search bar, then the scope sections. */
  const Browser = () => (
    <div className="memory-browser">
      <div className="memory-browser-bar">
        {activeTag !== null && (
          <button type="button" className="memory-filter-chip" onClick={() => setActiveTag(null)}>
            <span>
              {ctx.t("filter.by", {
                tag: activeTag ?? "",
              })}
            </span>
            <ctx.ui.Icon name="close" size="small" />
          </button>
        )}
        <div className="memory-browser-search">
          <ctx.ui.TextInput
            type="search"
            label={ctx.t("search")}
            placeholder={ctx.t("search")}
            value={query}
            onInput={setQuery}
            className="w-full"
          />
        </div>
        {filtering() && <ctx.ui.IconButton icon="close" label={ctx.t("filter.clear")} onClick={clearFilters} />}
      </div>
      {server() ? (
        !loading || hasAny() ? (
          !searchEmpty() ? (
            <>
              {sectionVisible(globalMatches) && (
                <section className="settings-section" aria-label={ctx.t("global")}>
                  <SectionHead
                    title={ctx.t("global")}
                    count={globalMatches.length}
                    actions={
                      !loading && !error && !filtering() && globalMatches.length > 0
                        ? addButton("global", ctx.t("add"))
                        : undefined
                    }
                  />
                  {!loading || global.length > 0 ? (
                    !error ? (
                      <Entries
                        scope="global"
                        entries={globalMatches}
                        empty={ctx.t("empty.global")}
                        hint={ctx.t("empty.global.hint")}
                        action={addButton("global", ctx.t("add.global"))}
                      />
                    ) : (
                      <ErrorState />
                    )
                  ) : (
                    <RowsLoading />
                  )}
                </section>
              )}
              {sectionVisible(projectMatches) && (
                <section className="settings-section" aria-label={ctx.t("project")}>
                  <SectionHead
                    title={ctx.t("project")}
                    count={projectMatches.length}
                    actions={
                      selected() !== null && (
                        <>
                          <ctx.ui.Select
                            label={ctx.t("project.select")}
                            value={selected() ?? undefined}
                            onChange={(value) => {
                              // Drop the previous project's rows before the new list arrives, so they never show under another project.
                              setProject([])
                              setManualProject(value)
                            }}
                            options={projects().map((item) => ({
                              value: item.id,
                              label: projectName(item),
                            }))}
                            className="max-w-[220px]"
                          />
                          {!loading &&
                            !error &&
                            !filtering() &&
                            projectMatches.length > 0 &&
                            addButton("project", ctx.t("add"))}
                        </>
                      )
                    }
                  />
                  {selected() !== null ? (
                    !loading || project.length > 0 ? (
                      !error ? (
                        <Entries
                          scope="project"
                          entries={projectMatches}
                          empty={ctx.t("empty.project")}
                          hint={ctx.t("empty.project.hint")}
                          action={addButton("project", ctx.t("add.project"))}
                        />
                      ) : (
                        <ErrorState />
                      )
                    ) : (
                      <RowsLoading />
                    )
                  ) : (
                    <EmptyState icon="memory" title={ctx.t("project.none")} hint={ctx.t("project.none.hint")} />
                  )}
                </section>
              )}
              {filtering() && (othersLoading() || crossCount() > 0) && (
                <section className="settings-section" aria-label={ctx.t("others")}>
                  <SectionHead title={ctx.t("others")} count={crossCount()} />
                  {!othersLoading() || crossCount() > 0 ? (
                    <div className="memory-groups">
                      {others().map((group) => (
                        <div className="memory-group">
                          <div className="memory-group-head">
                            <span className="memory-group-name">{group.name}</span>
                            <span className="settings-section-count">{group.entries.length}</span>
                          </div>
                          <div data-component="settings-list">
                            {group.entries.map((entry) => (
                              <Row scope="project" project={group.projectID} entry={entry} />
                            ))}
                          </div>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <RowsLoading />
                  )}
                </section>
              )}
              {pluginsVisible() && (
                <section className="settings-section" aria-label={ctx.t("plugin.title")}>
                  <SectionHead title={ctx.t("plugin.title")} count={pluginCount()} />
                  <p className="settings-section-description">{ctx.t("plugin.hint")}</p>
                  {!loading || pluginGroups.length > 0 ? (
                    !error ? (
                      pluginMatches.length > 0 ? (
                        <div className="memory-groups">
                          {pluginMatches.map((group) => (
                            <div className="memory-group">
                              <div className="memory-group-head">
                                <span className="memory-group-name">{group.plugin}</span>
                                <span className="settings-section-count">{group.entries.length}</span>
                              </div>
                              <div data-component="settings-list">
                                {group.entries.map((entry) => (
                                  <Row scope="plugin" plugin={group.plugin} entry={entry} />
                                ))}
                              </div>
                            </div>
                          ))}
                        </div>
                      ) : (
                        <EmptyState icon="memory" title={ctx.t("plugin.empty")} hint={ctx.t("plugin.empty.hint")} />
                      )
                    ) : (
                      <ErrorState />
                    )
                  ) : (
                    <RowsLoading />
                  )}
                </section>
              )}
            </>
          ) : (
            <EmptyState
              icon="magnifying-glass"
              title={ctx.t("empty.search")}
              hint={ctx.t("empty.search.hint")}
              action={
                <ctx.ui.Button variant="neutral" icon="close" onClick={clearFilters}>
                  {<span>{ctx.t("filter.clear")}</span>}
                </ctx.ui.Button>
              }
            />
          )
        ) : (
          <FlipLoading />
        )
      ) : (
        <EmptyState icon="warning" title={ctx.t("offline")} hint={ctx.t("offline.hint")} />
      )}
    </div>
  )
  const openBrowser = () => {
    ctx.dialogs.open(() => (
      <ctx.ui.Dialog title={ctx.t("content.dialog")} size="large" variant="settings">
        <Browser />
      </ctx.ui.Dialog>
    ))
  }

  // The host's Memory page keeps the settings; the entries live behind one summary row that opens this dialog.
  ctx.add(SettingsPage, {
    id: "memory-content",
    page: "memory",
    get title() {
      return ctx.t("content.section")
    },
    get entries() {
      return [
        {
          id: "memory-content",
          title: ctx.t("content.row"),
          description: ctx.t("content.hint"),
          keywords: "memory 记忆 remember 记住 长期记忆 content 内容 manage 管理",
        },
      ]
    },
    render: () => (
      <ctx.ui.SettingsSection title={ctx.t("content.section")}>
        <ctx.ui.SettingsRow id="memory-content" title={<span>{ctx.t("content.row")}</span>} description={updatedLine()}>
          <ctx.ui.Button variant="neutral" size="small" onClick={openBrowser}>
            <span>{ctx.t("content.browse")}</span>
          </ctx.ui.Button>
        </ctx.ui.SettingsRow>
      </ctx.ui.SettingsSection>
    ),
  })
}
export default setup
