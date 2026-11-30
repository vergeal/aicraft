import { produce } from "immer";
/** @jsxImportSource react */
import { clsx } from "clsx";
import { useEffect, useRef, useState, ReactNode } from "react";
import { Component } from "@aicraft/ui/react";
import { Button } from "@aicraft/ui/button";
import { Icon } from "@aicraft/ui/icon";
import { useLanguage } from "@/runtime/i18n/language";
import { useServer } from "@/runtime/server/current";
import { ServerConnection } from "@/runtime/server/registry";
import { displayName } from "@aicraft/ui/project-avatar";
import { ProjectFolder } from "@aicraft/ui/project-folder";
import { homeProjectDirectories } from "@/shell/layout/helpers";
import type { LocalProject } from "@/shell/state/layout";
import { useDirectoryPicker } from "@/workspaces/selection/picker";
import { addProjects } from "@/home/projects/add";
import { SettingsSearchEmpty } from "../search-empty";
import { SettingsSearchField } from "../search-field";
import { SettingsProjectRow } from "./project-row";
import { SettingsList } from "@/settings/list";
import { SettingsPageHeader } from "@/settings/page-header";
import "./project.css"
import "@/settings/search.css"
import "@/settings/settings.css"
export const SettingsProjects: Component<{
  server: ServerConnection.Any;
  active: boolean;
  onOpenProject: (project: LocalProject) => void;
  headerAction?: ReactNode;
}> = props => {
  const language = useLanguage();
  // The server provider mounts this page again for a new controller.
  const context = useServer().ctx;
  const pickDirectory = useDirectoryPicker();
  const [store, setStore] = useState({
    filter: "",
    others: false
  });
  // A row's button does not exist yet when it is added: the flag has to survive the render that mounts the row, so it
  // is a ref, not a variable the body resets each time it runs.
  const focus = useRef<string | undefined>(undefined);
  // Read during render: projects arrive from the server after mount, so a memo froze the empty list and a project
  // added elsewhere never appeared.
  const projects = context.projects.unique;
  const used = new Set(context.projects.used.map(project => project.id));
  const others = projects.filter(project => !used.has(project.id));
  const searchable = projects.length > 7 || others.length > 0;
  const query = searchable ? store.filter.trim().toLowerCase() : "";
  const filtered = projects.filter(project => !query || [displayName(project), project.worktree].some(value => value.toLowerCase().includes(query)));
  const added = filtered.filter(project => used.has(project.id));
  const otherResults = filtered.filter(project => !used.has(project.id));
  useEffect(() => {
    if (!searchable) setStore(__prev => produce(__prev, d => {
      d.filter = "";
    }));
  }, [searchable]);
  const addProject = () => pickDirectory({
    server: props.server,
    title: language.t("command.project.open"),
    multiple: true,
    onSelect: result => {
      const directories = homeProjectDirectories(result);
      void addProjects(context, directories).then(project => {
        if (project && directories.length === 1) props.onOpenProject(project);
      });
    }
  });
  return <>
      <SettingsPageHeader stacked={searchable} title={language.t("settings.projects.title")} description={language.t("settings.projects.description")} actions={<>
            {projects.length > 0 && <Button variant="contrast" icon="plus" onClick={addProject}>
                {language.t("home.project.add")}
              </Button>}
            {props.headerAction}
          </>}>
        {searchable && <SettingsSearchField value={store.filter} active={props.active} onInput={value => setStore(__prev => produce(__prev, d => {
        d.filter = value;
      }))} placeholder={language.t("settings.projects.search.placeholder")} />}
      </SettingsPageHeader>

      <div className="settings-tab-body">
        {filtered.length > 0 ? <div className="settings-section-stack">
            {added.length > 0 && <SettingsList>
                {added.map(project => <SettingsProjectRow key={project.worktree} project={project} server={props.server} onOpen={props.onOpenProject} onMount={button => {
              if (focus.current !== project.worktree) return;
              focus.current = undefined;
              requestAnimationFrame(() => button.focus());
            }} />)}
              </SettingsList>}
            {otherResults.length > 0 && <section className="settings-section">
                {!query ? <button type="button" className="settings-projects-group-trigger" aria-expanded={store.others} onClick={() => setStore(__prev => produce(__prev, d => {
            d.others = !d.others;
          }))}>
                    <span className={clsx("settings-projects-group-chevron", {
              open: store.others
            })}>
                      <Icon name="fill-triangle-down" size="small" />
                    </span>
                    <span className="settings-section-title">{language.t("settings.projects.other")}</span>
                    <span className="settings-section-count">{others.length}</span>
                  </button> : <h3 className="settings-section-title">{language.t("settings.projects.other")}</h3>}
                {(store.others || query) && <SettingsList>
                    {otherResults.map(project => <SettingsProjectRow key={project.worktree} project={project} server={props.server} onOpen={props.onOpenProject} onAdd={() => focus.current = project.worktree} />)}
                  </SettingsList>}
              </section>}
          </div> : !store.filter.trim() && projects.length === 0 ? <div className="settings-project-empty-card">
            <ProjectFolder className="mb-1 !size-6 [&_[data-slot=icon-svg]]:!size-5" />
            <div className="text-13-medium text-v2-text-text-base">{language.t("settings.projects.empty.title")}</div>
            <div className="text-13-regular text-v2-text-text-muted">
              {language.t("settings.projects.empty.description")}
            </div>
            <Button variant="contrast" icon="plus" className="mt-4" onClick={addProject}>
              {language.t("home.project.add")}
            </Button>
          </div> : store.filter.trim() ? <div className="settings-tab-search-empty">
            <SettingsSearchEmpty query={store.filter} />
          </div> : <div className="py-12 text-center text-v2-text-text-muted text-13-regular">
            {language.t("settings.projects.empty")}
          </div>}
      </div>
    </>;
};
