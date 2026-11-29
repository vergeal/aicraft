/** @jsxImportSource react */
import { clsx } from "clsx"
import { Dialog, DialogBody, DialogTitle } from "@aicraft/ui/dialog"
import { Icon } from "@aicraft/ui/icon"
import { Keybind } from "@aicraft/ui/keybind"
import { Loader } from "@aicraft/ui/loader"
import { SearchHighlight, SearchList, type SearchListRow } from "@aicraft/ui/search-list"
import { JSX, useMemo } from "react"
import { createStore } from "@aicraft/ui/react"
import { formatKeybindParts } from "@/shell/commands/command"
import { useLanguage } from "@/runtime/i18n/language"
import { useTabs } from "@/shell/tabs/tabs"
import { ActivityRing } from "@aicraft/ui/activity-ring"
import { SessionTabAvatarView } from "@/shell/layout/session-tab-avatar"
import { useSessionTabAvatarState } from "@/shell/layout/project-avatar-state"
import type { ServerConnection } from "@/runtime/server/registry"
import { getRelativeTime } from "@/shell/time"
import { createCommandPaletteFileEntry, createCommandPaletteModel, type CommandPaletteEntry } from "./palette"
import { createCommandPaletteSearch, matchesCommandPaletteEntry } from "./search"
export { matchesCommandPaletteEntry }
function groupKey(entry: CommandPaletteEntry) {
  return entry.type === "session" ? "session" : `${entry.type}:${entry.category}`
}
export function DialogCommandPalette(props: { onOpenFile?: (path: string) => void }) {
  const palette = createCommandPaletteModel(props)
  const items = (q: string) => {
    if (!q) return [...palette.preferredCommandEntries(), ...palette.recentFileEntries(), ...palette.sessions.items("")]
    return [
      ...palette.commandEntries().filter((entry) => matchesCommandPaletteEntry(entry, q)),
      ...palette.sessions.items(q),
      ...palette.settings.items(q),
    ]
  }
  return (
    <CommandPaletteView
      placeholder={palette.language.t("palette.search.placeholder")}
      items={items}
      sources={[
        palette.sessions.search,
        async (query, signal) => {
          if (!query) return palette.recentFileEntries()
          const files = await palette.file.searchFiles(query, {
            signal,
          })
          const category = palette.language.t("palette.group.files")
          return files.map((path) => createCommandPaletteFileEntry(path, category))
        },
      ]}
      highlight={palette.highlight}
      select={palette.select}
      close={palette.close}
    />
  )
}
export function CommandPaletteView(props: {
  placeholder: string
  items: (query: string) => CommandPaletteEntry[]
  sources: ((query: string, signal: AbortSignal) => Promise<CommandPaletteEntry[]>)[]
  highlight: (item: CommandPaletteEntry | undefined) => void
  select: (item: CommandPaletteEntry | undefined) => void
  close: () => void
}) {
  const language = useLanguage()
  const tabs = useTabs()
  const [store, setStore] = createStore({
    query: "",
  })
  const openSessions = useMemo(
    () => new Set(tabs.store.flatMap((tab) => (tab.type === "session" ? [`${tab.server}\0${tab.sessionId}`] : []))),
    [],
  )
  const sessionOpen = (entry: CommandPaletteEntry) =>
    !!entry.server && !!entry.sessionID && openSessions.has(`${entry.server}\0${entry.sessionID}`)
  const search = createCommandPaletteSearch({
    query: () => store.query,
    items: props.items,
    sources: props.sources,
    open: sessionOpen,
  })
  const empty = () =>
    search.loading() ? (
      <CommandPaletteState icon={<Loader className="size-4" />} text={language.t("common.loading")} />
    ) : search.failed() ? (
      <CommandPaletteState
        icon={<Icon name="circle-ban-sign" className="size-4 text-v2-state-fg-danger" />}
        text={language.t("common.requestFailed")}
      />
    ) : (
      <CommandPaletteState
        icon={<Icon name="magnifying-glass" className="size-4" />}
        text={language.t("palette.empty")}
      />
    )
  return (
    <Dialog className="command-palette command-palette-compact" size="normal" fit>
      <div className="sr-only">
        <DialogTitle>{props.placeholder}</DialogTitle>
      </div>
      <DialogBody className="command-palette-body" flush>
        <SearchList
          query={store.query}
          onQuery={(query) => setStore("query", query)}
          placeholder={props.placeholder}
          items={search.items()}
          key={(entry) => entry.id}
          section={groupKey}
          header={(entry) => entry.category || undefined}
          empty={empty()}
          onActive={props.highlight}
          onSelect={props.select}
          onClose={props.close}
        >
          {(item, row) => <PaletteRow row={row} item={item()} language={language} sessionOpen={sessionOpen(item())} />}
        </SearchList>
      </DialogBody>
    </Dialog>
  )
}
function CommandPaletteState(props: { icon: JSX.Element; text: string }) {
  return (
    <div className="command-palette-state">
      <span data-slot="command-palette-state-icon" aria-hidden="true">
        {props.icon}
      </span>
      <span>{props.text}</span>
    </div>
  )
}
function PaletteRow(props: {
  row: SearchListRow
  item: CommandPaletteEntry
  language: ReturnType<typeof useLanguage>
  sessionOpen: boolean
}) {
  const session = () =>
    props.item.server && props.item.directory && props.item.sessionID
      ? {
          server: props.item.server,
          directory: props.item.directory,
          sessionID: props.item.sessionID,
        }
      : undefined
  return (
    <button type="button" className="command-palette-row group" data-size="compact" {...props.row}>
      {props.item.type === "command" || props.item.type === "setting" ? (
        <>
          <div className="command-palette-row-main">
            <div className="command-palette-row-text">
              <span className="command-palette-title palette-menu-title" dir="auto">
                <SearchHighlight text={props.item.title} />
              </span>
              {props.item.description && (
                <span className="command-palette-description" dir="auto">
                  <SearchHighlight text={props.item.description} />
                </span>
              )}
            </div>
          </div>
          {props.item.keybind && (
            <Keybind keys={formatKeybindParts(props.item.keybind ?? "", props.language.t)} variant="neutral" />
          )}
        </>
      ) : props.item.type === "session" && session() ? (
        (session) => (
          <PaletteSessionRow
            item={props.item}
            server={session().server}
            directory={session().directory}
            sessionID={session().sessionID}
            language={props.language}
            sessionOpen={props.sessionOpen}
          />
        )
      ) : null}
    </button>
  )
}
function PaletteSessionRow(props: {
  item: CommandPaletteEntry
  server: ServerConnection.Key
  directory: string
  sessionID: string
  language: ReturnType<typeof useLanguage>
  sessionOpen: boolean
}) {
  const status = useSessionTabAvatarState(
    () => props.server,
    () => props.sessionID,
    () => true,
  )
  return (
    <>
      <div className="command-palette-row-main">
        <div className="relative shrink-0">
          {props.sessionOpen && (
            <span
              aria-hidden="true"
              className="pointer-events-none absolute top-1/2 h-3 w-0.5 -translate-y-1/2 rounded-[2px] bg-v2-background-bg-layer-04"
              style={{
                "inset-inline-start": "-6px",
              }}
            />
          )}
          {/* A busy session shows its activity ring instead of the unread dot, as session tabs do. */}
          <SessionTabAvatarView
            project={props.item.project}
            directory={props.directory}
            unread={status.unread() && !status.loading()}
          />
        </div>
        <div className="command-palette-row-text">
          <span
            className="command-palette-title palette-menu-title"
            dir="auto"
            className={clsx({
              "opacity-70": !!props.item.archived,
            })}
          >
            <SearchHighlight text={props.item.title} />
          </span>
          {props.item.description && (
            <span
              className="command-palette-description"
              dir="auto"
              className={clsx({
                "opacity-70": !!props.item.archived,
              })}
            >
              <SearchHighlight text={props.item.description} />
            </span>
          )}
        </div>
      </div>
      {/* The project avatar stays put; a working session shows its activity ring where its age would be. */}
      {status.loading() ? (
        <span className="command-palette-meta">
          <span className="sr-only">{props.language.t("session.timeline.working")}</span>
          <ActivityRing />
        </span>
      ) : (
        props.item.updated && (
          <span className="command-palette-meta">
            {getRelativeTime(new Date(props.item.updated).toISOString(), props.language.t)}
          </span>
        )
      )}
    </>
  )
}
