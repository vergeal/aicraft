import { Icon } from "@aicraft/ui/icon"
import { displayName } from "@aicraft/ui/project-avatar"
import { containsDirectory, getFilename } from "@aicraft/util/path"
import { createEffect, createMemo, Show, type JSX } from "solid-js"
import { ServerConnection } from "@/runtime/server/registry"
import { useGlobal } from "@/runtime/server/runtime"
import { useLayout } from "@/shell/state/layout"
import { useTabs } from "@/shell/tabs/tabs"
import { useSettingsSurface } from "@/settings/surface"
import { workspaceSelectionDirectories } from "@/workspaces/paths"
import "@/settings/settings.css"

/** The heading of a settings page: one title, one short description, and any page-level actions. */
export function SettingsPageHeader(props: {
  title: string
  description?: string
  actions?: JSX.Element
  /** Stacks a page-level search field or filter below the heading. */
  stacked?: boolean
  class?: string
  children?: JSX.Element
}) {
  const location = useSettingsLocation()

  return (
    <div
      class="settings-tab-header"
      classList={{
        "settings-tab-header--stacked": props.stacked,
        [props.class ?? ""]: !!props.class,
      }}
    >
      <div class="settings-tab-header-row">
        <div class="settings-tab-header-copy">
          <div class="settings-tab-header-title-row">
            <h2 class="settings-tab-title">{props.title}</h2>
            <Show when={location()}>
              {(item) => (
                <span class="settings-location-badge" title={item().workspace}>
                  <Icon name="monitor" class="settings-location-badge-icon" aria-hidden="true" />
                  <span class="settings-location-badge-label">{item().workspace}</span>
                  <Show when={item().branch}>
                    {(branch) => (
                      <>
                        <span class="settings-location-badge-divider" aria-hidden="true" />
                        <Icon name="branch" class="settings-location-badge-icon" aria-hidden="true" />
                        <span class="settings-location-badge-label">{branch()}</span>
                      </>
                    )}
                  </Show>
                </span>
              )}
            </Show>
          </div>
          <Show when={props.description}>
            {(description) => <p class="settings-tab-description">{description()}</p>}
          </Show>
        </div>
        <Show when={props.actions}>
          <div class="settings-tab-header-actions">{props.actions}</div>
        </Show>
      </div>
      {props.children}
    </div>
  )
}

/**
 * The workspace a settings page belongs to: the directory Settings was opened from (a session, a draft, a project or
 * the selected home project) and the branch checked out there. Without a directory it shows nothing, so global pages
 * opened from Home stay clean instead of naming a worktree the page does not act on.
 */
function useSettingsLocation() {
  const surface = useSettingsSurface()
  const global = useGlobal()
  const layout = useLayout()
  const tabs = useTabs()

  const server = createMemo(() => {
    const view = surface.view()

    return view.type === "project" ? view.server : surface.sourceServer()
  })

  const directory = createMemo(() => {
    const view = surface.view()

    if (view.type === "project") return view.project

    const route = surface.route()

    if (route.type === "session")
      return global.serverCtx(route.server)?.data.session.get(route.sessionId)?.location.directory

    if (route.type === "draft") {
      const draft = tabs.store.find((item) => item.type === "draft" && item.draftID === route.draftID)

      return draft?.type === "draft" ? draft.directory : undefined
    }

    return layout.home.selection().directory
  })

  const ctx = createMemo(() => {
    const key = server()

    return key ? global.serverCtx(ServerConnection.Key.make(key)) : undefined
  })

  const project = createMemo(() => {
    const path = directory()

    if (!path) return

    return ctx()
      ?.projects.list()
      .find((item) => item.worktree === path || containsDirectory(item.worktree, path))
  })

  // A branch only exists once the location has been synced; sessions sync on their own, so a settings page opened
  // straight from Home asks once when it resolves.
  createEffect(() => {
    const path = directory()
    const value = ctx()

    if (!path || !value) return

    void value.data.location.vcs.sync({ directory: path }).catch(() => undefined)
  })

  return createMemo(() => {
    const path = directory()
    const item = project()

    if (!path || !item) return

    const root = workspaceSelectionDirectories(item, []).find((candidate) => containsDirectory(candidate, path))

    return {
      workspace: root ? getFilename(root) : displayName(item),
      branch: ctx()?.data.location.vcs.info({ directory: path })?.branch.current,
    }
  })
}
