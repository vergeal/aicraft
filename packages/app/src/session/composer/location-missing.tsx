/** @jsxImportSource react */
import { createPortal } from "react-dom"
import { Button } from "@aicraft/ui/button"
import { useDialog } from "@aicraft/ui/context/dialog"
import { DockShell, DockTray } from "@aicraft/ui/dock-surface"
import { Icon } from "@aicraft/ui/icon"
import { Loader } from "@aicraft/ui/loader"
import { Menu } from "@aicraft/ui/menu"
import { MenuScroll } from "@aicraft/ui/menu-scroll"
import { getFilename, sameDirectory } from "@aicraft/util/path"
import { useMutation } from "@tanstack/react-query"
import { useEffect, useId, useState, useRef } from "react"

import { useLanguage } from "@/runtime/i18n/language"
import { useData, useServer } from "@/runtime/server/current"
import { showToast } from "@/shell/notifications/toast"
import { createWorktree } from "@/workspaces/create"
import { useDirectoryPicker } from "@/workspaces/selection/picker"
import "./location-missing.css"
export function SessionLocationMissing(props: { sessionID: string; projectID: string; directory: string }) {
  const language = useLanguage()
  const server = useServer()
  const data = useData()
  const dialog = useDialog()
  const pickDirectory = useDirectoryPicker()
  const [state, setStoredState] = useState({
    restoreFocus: false,
    worktreesOpen: false,
    search: "",
  })
  // The picker's fields are written one at a time; a whole-object write replaces all of them.
  const setState = (next: Partial<typeof state> | keyof typeof state, value?: unknown) =>
    setStoredState((current) =>
      typeof next === "string"
        ? { ...current, [next]: value as never }
        : { ...current, ...next },
    )
  const project = () => data.project.get(props.projectID)
  // The worktrees are fetched when the picker opens; the list starts empty so the first open never suspends.
  const [worktrees, setWorktrees] = useState<Awaited<ReturnType<typeof server.ctx.sync.worktrees.list>>>([])
  const [worktreesLoading, setWorktreesLoading] = useState(false)
  const worktreesOpen = state.worktreesOpen
  useEffect(() => {
    if (!worktreesOpen) return
    let abandoned = false
    setWorktreesLoading(true)
    void (async () => {
      await server.ctx.sync.worktrees.refresh(props.projectID)
      const items = await server.ctx.sync.worktrees.list(props.projectID)
      if (abandoned) return
      if (!items)
        showToast({
          variant: "error",
          title: language.t("session.location.worktreesFailed"),
        })
      setWorktrees(items ?? [])
      setWorktreesLoading(false)
    })()
    return () => {
      abandoned = true
    }
  }, [worktreesOpen, props.projectID, server, language])
  const otherWorktrees = () =>
    (worktrees ?? []).filter(
      (item) => item.strategy && !sameDirectory(item.directory, props.directory),
    )
  const searchable = () => otherWorktrees().length >= 10
  const visibleWorktrees = () => {
    const query = state.search.trim().toLowerCase()
    const matches = query
      ? otherWorktrees().filter((item) => getFilename(item.directory).toLowerCase().includes(query))
      : otherWorktrees()
    return matches.slice(0, 10)
  }
  const button = useRef<HTMLButtonElement | undefined>(undefined)
  // Holds the loaded list's field; a plain local would be reset on every render.
  const searchInput = useRef<HTMLInputElement | null>(null)
  const move = useMutation({
    mutationFn: async (input: { source: "worktree" | "directory"; directory?: string }) => {
      // The missing worktree cannot resolve its own Location, so create from the project's saved checkout.
      const current = project()
      const destination =
        input.directory ??
        (current &&
          (await createWorktree({
            api: server.ctx.sdk.api,
            data,
            directory: current.canonical,
            project: {
              id: current.id,
              canonical: current.canonical,
              directory: current.canonical,
            },
          })))
      if (!destination) return
      await server.ctx.sdk.api.session.move({
        sessionID: props.sessionID,
        directory: destination,
      })
    },
    onError: (error) => {
      setState("restoreFocus", true)
      showToast({
        variant: "error",
        title: language.t("session.location.moveFailed"),
        description: error instanceof Error ? error.message : language.t("common.requestFailed"),
      })
    },
  })
  const pending = (source: "worktree" | "directory") => move.isPending && move.variables?.source === source
  const id = useId()
  // 迁移请求结束后才把焦点还回按钮；依赖写空只会在首帧判断一次（那时没有待恢复的焦点）。
  useEffect(() => {
    if (!state.restoreFocus || move.isPending || dialog.active) return
    setState("restoreFocus", false)
    button.current?.focus()
  }, [state.restoreFocus, move.isPending, dialog.active])
  function choose() {
    if (move.isPending) return
    pickDirectory({
      server: server.conn,
      title: language.t("session.location.choose"),
      onSelect: (result) => {
        const selected = Array.isArray(result) ? result[0] : result
        if (selected)
          move.mutate({
            source: "directory",
            directory: selected,
          })
        if (!selected) setState("restoreFocus", true)
      },
    })
  }
  return (
    <div data-component="session-location-missing">
      <DockShell data-slot="location-body">
        <div
          role="group"
          aria-labelledby={`${id}-title`}
          aria-describedby={`${id}-path ${id}-description`}
          data-slot="location-status"
        >
          <Icon name="warning" />
          <div data-slot="location-details">
            <div id={`${id}-title`} role="status" data-slot="location-title">
              {language.t("session.location.unavailable")}
            </div>
            <div id={`${id}-path`} data-slot="location-path">
              {props.directory}
            </div>
            <div id={`${id}-description`} data-slot="location-description">
              {language.t("session.location.description")}
            </div>
          </div>
        </div>
      </DockShell>
      <DockTray data-slot="location-footer">
        {project()?.vcs === "git" && (
          <Menu
            placement="top-end"
            onOpenChange={(open) =>
              setState({
                worktreesOpen: open,
                search: "",
              })
            }
          >
            <Menu.Trigger
              as={Button}
              variant={pending("worktree") ? "loading" : "neutral"}
              size="large"
              disabled={move.isPending}
            >
              {pending("worktree") && <Loader />}
              {language.t(pending("worktree") ? "session.location.moving" : "session.location.worktree")}
              {!pending("worktree") && <Icon name="chevron-down" size="small" />}
            </Menu.Trigger>
            {createPortal(
              <Menu.Content
                onKeyDownCapture={(event) => {
                  // Hovering an item moves focus to it, so send typing back to the search field before type-ahead runs.
                  const field = searchInput.current
                  if (!field || event.target === field) return
                  if (event.ctrlKey || event.metaKey || event.altKey) return
                  if (event.key.length !== 1 && event.key !== "Backspace") return
                  if (event.key === " " && !state.search) return
                  event.stopPropagation()
                  field.focus({
                    preventScroll: true,
                  })
                }}
                className="max-h-[66.667dvh] w-[200px] !p-0"
              >
                <MenuScroll viewportClass="p-0.5">
                  <Menu.Item
                    onSelect={() =>
                      move.mutate({
                        source: "worktree",
                      })
                    }
                    disabled={move.isPending}
                  >
                    <Icon name="plus" />
                    <span className="min-w-0 flex-1 truncate">{language.t("workspace.new")}</span>
                  </Menu.Item>
                  {(worktreesLoading || otherWorktrees().length > 0) && <Menu.Separator className="h-[0.5px]" />}
                  {worktreesLoading && otherWorktrees().length === 0 && (
                    <Menu.Item disabled>{language.t("common.loading")}</Menu.Item>
                  )}
                  {searchable() && (
                    <div className="flex h-7 items-center gap-2 rounded-sm ps-3 pe-2 text-v2-icon-icon-muted">
                      <Icon name="magnifying-glass" size="small" className="shrink-0" />
                      <input
                        // Worktrees load after the menu opens, so focus the field once it mounts.
                        ref={(element) => {
                          searchInput.current = element
                          if (!element) return
                          requestAnimationFrame(() =>
                            requestAnimationFrame(() =>
                              element.focus({
                                preventScroll: true,
                              }),
                            ),
                          )
                        }}
                        value={state.search}
                        placeholder={language.t("session.new.workspace.search.placeholder")}
                        aria-label={language.t("session.new.workspace.search.placeholder")}
                        className="h-7 min-w-0 flex-1 border-0 bg-transparent text-[15px] font-[400] leading-5 tracking-[-0.04px] text-v2-text-text-base outline-none placeholder:text-v2-text-text-faint"
                        onInput={(event) => setState("search", event.currentTarget.value)}
                        onKeyDown={(event) => {
                          if (
                            event.key === "Escape" ||
                            event.key === "ArrowDown" ||
                            event.key === "ArrowUp" ||
                            event.key === "Enter"
                          )
                            return
                          event.stopPropagation()
                        }}
                      />
                    </div>
                  )}
                  {state.search.trim() && visibleWorktrees().length === 0 && (
                    <div className="px-3 py-4 text-center text-[15px] font-[400] leading-5 text-v2-text-text-muted">
                      {language.t("session.new.workspace.search.empty")}
                    </div>
                  )}
                  {visibleWorktrees().map((worktree) => (
                    <Menu.Item
                      title={worktree.directory}
                      onSelect={() =>
                        move.mutate({
                          source: "worktree",
                          directory: worktree.directory,
                        })
                      }
                      disabled={move.isPending}
                    >
                      <Icon name="outline-worktree" />
                      <span className="min-w-0 flex-1 truncate">{getFilename(worktree.directory)}</span>
                    </Menu.Item>
                  ))}
                </MenuScroll>
              </Menu.Content>,
              document.body,
            )}
          </Menu>
        )}
        <Button
          ref={(el) => { button.current = el ?? undefined }}
          variant={pending("directory") ? "loading" : "submit"}
          size="large"
          onClick={choose}
          disabled={move.isPending}
        >
          {pending("directory") && <Loader />}
          {language.t(pending("directory") ? "session.location.moving" : "session.location.choose")}
        </Button>
      </DockTray>
    </div>
  )
}
