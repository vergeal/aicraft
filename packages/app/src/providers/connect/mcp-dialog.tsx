/** @jsxImportSource react */
import { useEffect, useMemo } from "react"
import { Component } from "@aicraft/ui/react"
import { createStore } from "@aicraft/ui/react"
import fuzzysort from "fuzzysort"
import { Predicate } from "effect"
import type { McpServer } from "@aicraft/client/promise"
import { useData } from "@/runtime/server/current"
import { useWorkspaceLocation } from "@/workspaces/location"
import { Button } from "@aicraft/ui/button"
import { Dialog, DialogBody, DialogHeader, DialogTitle, DialogTitleGroup } from "@aicraft/ui/dialog"
import { Icon } from "@aicraft/ui/icon"
import { ErrorDetails } from "@aicraft/ui/error-details"
import { SearchList } from "@aicraft/ui/search-list"
import { Switch } from "@aicraft/ui/switch"
import { TruncatedText } from "@aicraft/ui/truncated-text"
import { useLanguage } from "@/runtime/i18n/language"
import { useMcpToggle } from "@/providers/connect/mcp"
import { usePlatform } from "@/runtime/platform/platform"
import { showToast } from "@/shell/notifications/toast"
const statusLabels = {
  connected: "mcp.status.connected",
  failed: "mcp.status.failed",
  needs_auth: "mcp.status.needs_auth",
  disabled: "mcp.status.disabled",
} as const

/** The MCPs dialog for the current workspace. */
export const DialogSelectMcp: Component = () => {
  const sdk = useWorkspaceLocation()
  return <DialogMcp directory={sdk().directory} />
}

/** Lists the MCP servers of `directory`; `server` opens directly on that server's error. */
export const DialogMcp: Component<{
  directory: string
  server?: string
}> = (props) => {
  const data = useData()
  const directory = () => props.directory
  const toggle = useMcpToggle(directory)
  const target = () => {
    const current = toggle.isPending ? toggle.variables : undefined
    return Predicate.isString(current) ? current : current?.name
  }
  useEffect(
    () =>
      void data.location.mcp.server
        .sync({
          directory: directory(),
        })
        .catch(() => undefined),
    [],
  )
  return (
    <McpDialog
      servers={data.location.mcp.server.list({
        directory: directory(),
      })}
      server={props.server}
      pending={toggle.isPending}
      target={target()}
      onToggle={(input) => toggle.mutate(input)}
    />
  )
}
export function McpDialog(props: {
  servers: McpServer[] | undefined
  server?: string
  pending: boolean
  target?: string
  onToggle: (
    input:
      | string
      | {
          name: string
          enabled: boolean
        },
  ) => void
}) {
  const language = useLanguage()
  const platform = usePlatform()
  const [store, setStore] = createStore<{
    detail?: string
    copied: boolean
    query: string
  }>({
    detail: props.server,
    copied: false,
    query: "",
  })
  const loaded = () => props.servers
  const servers = useMemo(() => loaded() ?? [], [])
  const items = useMemo(
    () =>
      servers
        .map((server) => ({
          name: server.name,
          status: server.status.status,
        }))
        .sort((a, b) => a.name.localeCompare(b.name)),
    [servers],
  )
  const results = useMemo(() => {
    const query = store.query.trim()
    if (!query) return items
    return fuzzysort
      .go(query, items, {
        keys: ["name", "status"],
      })
      .map((result) => result.obj)
      .sort((a, b) => a.name.localeCompare(b.name))
  }, [items])

  // Like the TUI, a failed server's row opens its error; retrying and disabling happen there.
  const failure = useMemo(() => {
    const server = servers.find((item) => item.name === store.detail)
    return server?.status.status === "failed"
      ? {
          name: server.name,
          error: server.status.error,
        }
      : undefined
  }, [servers])
  const toggleServer = (name: string) => {
    const status = servers.find((server) => server.name === name)?.status.status
    if (!status || status === "pending" || props.pending) return
    props.onToggle(name)
  }
  const select = (name: string) => {
    if (servers.find((server) => server.name === name)?.status.status !== "failed") return toggleServer(name)
    setStore({
      detail: name,
      copied: false,
    })
    requestAnimationFrame(() => backRef?.focus())
  }

  // The list stays mounted behind the error, so going back keeps the search, the highlight and the scroll.
  const back = () => {
    setStore("detail", undefined)
    requestAnimationFrame(() => listRef?.querySelector<HTMLInputElement>('[role="combobox"]')?.focus())
  }
  const onDetailKeyDown = (event: KeyboardEvent) => {
    if (event.key !== "Escape") return
    event.preventDefault()
    event.stopPropagation()
    back()
  }

  // A successful retry or a removed server leaves nothing to show, so return to the list.
  useEffect(
    on(failure, (current) => {
      if (store.detail && loaded() && !current) back()
    }),
  )
  const copy = (current: { name: string; error: string }) => {
    const details = language.t("dialog.mcp.error.details", {
      name: current.name,
      error: current.error,
    })
    return (platform.writeClipboardText?.(details) ?? navigator.clipboard.writeText(details))
      .then(() => setStore("copied", true))
      .catch((error) =>
        showToast({
          variant: "error",
          title: language.t("dialog.mcp.error.copyFailed"),
          description: error instanceof Error ? error.message : String(error),
        }),
      )
  }
  let listRef: HTMLDivElement | undefined
  let backRef: HTMLButtonElement | undefined
  return (
    // Like the model picker and the TUI, the list has no visible header; the search field leads.
    <Dialog className="command-palette command-palette-compact search-list-dialog mcp-dialog" size="large" fit>
      {failure ? (
        // Escape steps back to the list, like the TUI, instead of closing the dialog.
        <div className="contents" data-owns-escape onKeyDown={onDetailKeyDown}>
          <DialogHeader>
            <div className="mcp-error-heading">
              <button
                ref={backRef}
                type="button"
                autoFocus
                className="flex size-5 shrink-0 items-center justify-center rounded-full text-v2-icon-icon-muted hover:bg-v2-overlay-simple-overlay-hover focus-visible:bg-v2-overlay-simple-overlay-hover focus-visible:outline-none"
                onClick={back}
                aria-label={language.t("common.goBack")}
              >
                <Icon name="arrow-left" size="small" />
              </button>
              <DialogTitleGroup
                title={
                  <span dir="auto" className="[overflow-wrap:anywhere]">
                    {failure.name}
                  </span>
                }
                description={language.t("dialog.mcp.error.status")}
              />
            </div>
          </DialogHeader>
          <DialogBody className="search-list-body">
            <ErrorDetails error={failure.error}>
              <Button
                className="error-details-copy"
                variant="ghost-muted"
                icon={store.copied ? "check" : "copy"}
                onClick={() => void copy(failure)}
              >
                {language.t(store.copied ? "common.copied" : "dialog.mcp.error.copy")}
              </Button>
              <Button
                variant="ghost"
                disabled={props.pending}
                onClick={() =>
                  props.onToggle({
                    name: failure.name,
                    enabled: false,
                  })
                }
              >
                {language.t("dialog.mcp.error.disable")}
              </Button>
              <Button variant="contrast" disabled={props.pending} onClick={() => toggleServer(failure.name)}>
                {language.t("common.retry")}
              </Button>
            </ErrorDetails>
          </DialogBody>
        </div>
      ) : (
        <div className="sr-only">
          <DialogTitle>{language.t("dialog.mcp.title")}</DialogTitle>
        </div>
      )}
      <div
        className="contents"
        ref={listRef}
        style={{
          display: failure ? "none" : undefined,
        }}
      >
        <DialogBody className="command-palette-body">
          <SearchList
            query={store.query}
            onQuery={(query) => setStore("query", query)}
            placeholder={language.t("dialog.mcp.search.placeholder")}
            items={results}
            key={(item) => item.name}
            empty={language.t(items.length > 0 ? "dialog.mcp.search.empty" : "dialog.mcp.empty")}
            onSelect={(item) => select(item.name)}
          >
            {(item, row) => {
              const server = () => servers.find((entry) => entry.name === item().name)
              const status = () => server()?.status
              const error = () => {
                const current = status()
                return current?.status === "failed" ? current.error : undefined
              }

              // The switch would start sign-in anyway, so an auth-gated server shows that action instead.
              const signIn = () => status()?.status === "needs_auth" && !!server()?.integrationID
              const busy = () => props.target === item().name

              // The dot shows the status, as in the session's MCP list; the words stay for assistive technology.
              const label = () => {
                const current = status()?.status
                return current && current !== "pending" ? language.t(statusLabels[current]) : undefined
              }
              return (
                <div {...row} data-option-key={item().name} data-status={status()?.status} data-size="compact">
                  <span className="mcp-dialog-lead">
                    <span className="mcp-dialog-status" aria-hidden="true">
                      <span className="mcp-status-dot" data-status={status()?.status} />
                    </span>
                    <TruncatedText text={item().name} className="mcp-dialog-name" />
                  </span>
                  <div className="mcp-trailing" onClick={(event) => event.stopPropagation()}>
                    {error() && (
                      <Button
                        size="small"
                        variant="ghost-muted"
                        className="mcp-status-action"
                        aria-label={language.t("dialog.mcp.error.viewLabel", {
                          name: item().name,
                        })}
                        onClick={() => select(item().name)}
                      >
                        {language.t("dialog.mcp.error.view")}
                      </Button>
                    )}
                    {signIn() ? (
                      <Button
                        size="small"
                        variant="ghost-muted"
                        className="mcp-status-action"
                        disabled={busy()}
                        aria-busy={busy()}
                        aria-label={language.t("dialog.mcp.signIn.open", {
                          name: item().name,
                        })}
                        onClick={() => toggleServer(item().name)}
                      >
                        {language.t(busy() ? "dialog.mcp.signingIn" : "dialog.mcp.signIn")}
                      </Button>
                    ) : (
                      <Switch
                        checked={!!status() && status()?.status !== "disabled"}
                        disabled={status()?.status === "pending" || busy()}
                        description={label()}
                        className="[&_[data-slot=switch-description]]:sr-only"
                        onChange={(enabled) => {
                          if (props.pending) return
                          props.onToggle({
                            name: item().name,
                            enabled,
                          })
                        }}
                      >
                        <span className="sr-only">{item().name}</span>
                      </Switch>
                    )}
                  </div>
                </div>
              )
            }}
          </SearchList>
        </DialogBody>
      </div>
    </Dialog>
  )
}
