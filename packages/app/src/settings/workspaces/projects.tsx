/** @jsxImportSource react */
import { clsx } from "clsx"
import { JSX, useEffect, useMemo } from "react"
import { Component } from "@aicraft/ui/react"
import { createStore } from "@aicraft/ui/react"
import { Button } from "@aicraft/ui/button"
import { Icon } from "@aicraft/ui/icon"
import { useLanguage } from "@/runtime/i18n/language"
import { useServer } from "@/runtime/server/current"
import { ServerConnection } from "@/runtime/server/registry"
import { displayName } from "@aicraft/ui/project-avatar"
import { ProjectFolder } from "@aicraft/ui/project-folder"
import { homeProjectDirectories } from "@/shell/layout/helpers"
import type { LocalProject } from "@/shell/state/layout"
import { useDirectoryPicker } from "@/workspaces/selection/picker"
import { addProjects } from "@/home/projects/add"
import { SettingsSearchEmpty } from "../search-empty"
import { SettingsSearchField } from "../search-field"
import { SettingsProjectRow } from "./project-row"
import { SettingsList } from "@/settings/list"
import { SettingsPageHeader } from "@/settings/page-header"
export const SettingsProjects: Component<{
  server: ServerConnection.Any
  active: boolean
  onOpenProject: (project: LocalProject) => void
  headerAction?: JSX.Element
}> = (props) => {
  const language = useLanguage()
  // The server provider mounts this page again for a new controller.
  const context = useServer().ctx
  const pickDirectory = useDirectoryPicker()
  const [store, setStore] = createStore({
    filter: "",
    others: false,
  })
  let focus: string | undefined
  const projects = useMemo(() => context.projects.unique(), [])
  const used = useMemo(() => new Set(context.projects.used().map((project) => project.id)), [])
  const others = useMemo(() => projects.filter((project) => !used.has(project.id)), [projects, used])
  const searchable = useMemo(() => projects.length > 7 || others.length > 0, [projects, others])
  const query = useMemo(() => (searchable ? store.filter.trim().toLowerCase() : ""), [searchable])
  const filtered = useMemo(
    () =>
      projects.filter(
        (project) =>
          !query || [displayName(project), project.worktree].some((value) => value.toLowerCase().includes(query)),
      ),
    [projects, query],
  )
  const added = useMemo(() => filtered.filter((project) => used.has(project.id)), [filtered, used])
  const otherResults = useMemo(() => filtered.filter((project) => !used.has(project.id)), [filtered, used])
  useEffect(() => {
    if (!searchable) setStore("filter", "")
  }, [searchable])
  const addProject = () =>
    pickDirectory({
      server: props.server,
      title: language.t("command.project.open"),
      multiple: true,
      onSelect: (result) => {
        const directories = homeProjectDirectories(result)
        void addProjects(context, directories).then((project) => {
          if (project && directories.length === 1) props.onOpenProject(project)
        })
      },
    })
  return (
    <>
      <SettingsPageHeader
        stacked={searchable}
        title={language.t("settings.projects.title")}
        description={language.t("settings.projects.description")}
        actions={
          <>
            {projects.length > 0 && (
              <Button variant="contrast" icon="plus" onClick={addProject}>
                {language.t("home.project.add")}
              </Button>
            )}
            {props.headerAction}
          </>
        }
      >
        {searchable && (
          <SettingsSearchField
            value={store.filter}
            active={props.active}
            onInput={(value) => setStore("filter", value)}
            placeholder={language.t("settings.projects.search.placeholder")}
          />
        )}
      </SettingsPageHeader>

      <div className="settings-tab-body">
        {filtered.length > 0 ? (
          <div className="settings-section-stack">
            {added.length > 0 && (
              <SettingsList>
                <Key each={added} by="worktree">
                  {(project) => (
                    <SettingsProjectRow
                      project={project()}
                      server={props.server}
                      onOpen={props.onOpenProject}
                      onMount={(button) => {
                        if (focus !== project().worktree) return
                        focus = undefined
                        requestAnimationFrame(() => button.focus())
                      }}
                    />
                  )}
                </Key>
              </SettingsList>
            )}
            {otherResults.length > 0 && (
              <section className="settings-section">
                {!query ? (
                  <button
                    type="button"
                    className="settings-projects-group-trigger"
                    aria-expanded={store.others}
                    onClick={() => setStore("others", (value) => !value)}
                  >
                    <span
                      className="settings-projects-group-chevron"
                      className={clsx({
                        open: store.others,
                      })}
                    >
                      <Icon name="fill-triangle-down" size="small" />
                    </span>
                    <span className="settings-section-title">{language.t("settings.projects.other")}</span>
                    <span className="settings-section-count">{others.length}</span>
                  </button>
                ) : (
                  <h3 className="settings-section-title">{language.t("settings.projects.other")}</h3>
                )}
                {(store.others || query) && (
                  <SettingsList>
                    <Key each={otherResults} by="worktree">
                      {(project) => (
                        <SettingsProjectRow
                          project={project()}
                          server={props.server}
                          onOpen={props.onOpenProject}
                          onAdd={() => (focus = project().worktree)}
                        />
                      )}
                    </Key>
                  </SettingsList>
                )}
              </section>
            )}
          </div>
        ) : !store.filter.trim() && projects.length === 0 ? (
          <div className="settings-project-empty-card">
            <ProjectFolder className="mb-1 !size-6 [&_[data-slot=icon-svg]]:!size-5" />
            <div className="text-13-medium text-v2-text-text-base">{language.t("settings.projects.empty.title")}</div>
            <div className="text-13-regular text-v2-text-text-muted">
              {language.t("settings.projects.empty.description")}
            </div>
            <Button variant="contrast" icon="plus" className="mt-4" onClick={addProject}>
              {language.t("home.project.add")}
            </Button>
          </div>
        ) : store.filter.trim() ? (
          <div className="settings-tab-search-empty">
            <SettingsSearchEmpty query={store.filter} />
          </div>
        ) : (
          <div className="py-12 text-center text-v2-text-text-muted text-13-regular">
            {language.t("settings.projects.empty")}
          </div>
        )}
      </div>
    </>
  )
}
