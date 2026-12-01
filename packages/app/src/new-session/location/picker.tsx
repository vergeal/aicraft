import type * as React from "react";
import { produce } from "immer";
/** @jsxImportSource react */
import { clsx } from "clsx";
import { Badge } from "@aicraft/ui/badge";
import { Icon } from "@aicraft/ui/icon";
import { Keybind } from "@aicraft/ui/keybind";
import { MenuScroll } from "@aicraft/ui/menu-scroll";
import { SelectionIndicator } from "@aicraft/ui/selection-indicator";
import { displayName } from "@aicraft/ui/project-avatar";
import { ProjectFolder } from "@aicraft/ui/project-folder";
import { TextInput } from "@aicraft/ui/text-input";
import { createTypeahead } from "@aicraft/ui/typeahead";
import { getFilename } from "@aicraft/util/path";
import { useEffect, useRef, useState } from "react";
import { useElementCallback } from "@aicraft/ui/react";
import { useResource } from "@aicraft/ui/use-resource";
import { createStore, mutate } from "@aicraft/ui/state";
import { useStoreOnce } from "@aicraft/ui/state/react";
import type { PromptProject, PromptProjectController, PromptServer } from "@/new-session/project/selector";
import type { NewSessionWorkspaceController } from "@/new-session/workspace/controller";
import { useLanguage } from "@/runtime/i18n/language";
import { useServerSDK } from "@/runtime/server/client";
import { ServerConnection, useServers } from "@/runtime/server/registry";
import { useGlobal } from "@/runtime/server/runtime";
import { useCommand } from "@/shell/commands/command";
import { workspaceSelectionDirectories } from "@/workspaces/paths";
import "./picker.css"
import "@/new-session/card.css"
import "@/new-session/location/picker.css"
import "@/shell/commands/dialog.css"
import "@/shell/palette-menu.css"
type LocationEntry = {
  id: string;
  type: "project";
  project: PromptProject;
} | {
  id: string;
  type: "add";
} | {
  id: string;
  type: "server";
  server: PromptServer;
} | {
  id: string;
  type: "workspace";
  value: string;
  directory: string;
};

/**
 * The new-session location picker: a small card anchored to the project and worktree chips. The project card lists every
 * project from the ready servers flat; the worktree card lists the worktree destinations for one Git project.
 */
export function useNewSessionLocationPicker(input: {
  project: PromptProjectController;
  workspace: NewSessionWorkspaceController;
  onDone: () => void;
}) {
  // The card reads this store, so it lives as a subscribable value the reader
  // selects from rather than a snapshot.
  const state = useStoreOnce(() => createStore<PickerStore>({
    open: false
  }));
  // Solid's store setter, kept as one call: the picker writes one field at a
  // time, and a partial object merges.
  const setState = (next: Partial<PickerStore> | "open", value?: unknown) => {
    mutate(state, d => {
      if (typeof next === "string") {
        // SAFETY: the one path call sets `open`, a boolean.
        d.open = value as boolean;
        return;
      }
      Object.assign(d, next);
    });
  };
  return {
    state,
    project: input.project,
    workspace: input.workspace,
    open(options?: {
      project?: PromptProject;
      onWorkspace?: (value: string) => void;
    }) {
      setState({
        open: true,
        drilled: options?.project,
        onWorkspace: options?.onWorkspace
      });
    },
    setOpen(open: boolean) {
      if (open) return setState("open", true);
      setState({
        open: false,
        drilled: undefined,
        onWorkspace: undefined
      });
      input.onDone();
    },
    /** Closes the card and returns focus to the composer. Picking a destination also ends with this. */
    finish() {
      setState({
        open: false,
        drilled: undefined,
        onWorkspace: undefined
      });
      input.onDone();
    }
  };
}
type PickerStore = {
  open: boolean;
  /** The project the card opens on, when the worktree chip opened it. */
  drilled?: PromptProject;
  onWorkspace?: (value: string) => void;
};
export type NewSessionLocationPicker = ReturnType<typeof useNewSessionLocationPicker>;
export function NewSessionLocationCard(props: {
  picker: NewSessionLocationPicker;
  drilled?: PromptProject;
}) {
  const language = useLanguage();
  const command = useCommand();
  const global = useGlobal();
  const servers = useServers();
  const serverSDK = useServerSDK();
  const [store, setStore] = useState<{
    /** The project whose worktrees the card lists; only the worktree chip opens the card with it. */
    drilled?: PromptProject;
    picking?: boolean;
    query: string;
    /** The project list to restore when stepping back out of the server step. */
    back?: {
      query: string;
      active: string;
    };
  }>({
    query: "",
    drilled: props.drilled
  });
  const [searched, setSearched] = useState(false);
  const connection = (project: PromptProject) => project.server ? servers.list.find(item => ServerConnection.key(item) === project.server!.key) : serverSDK.server;
  const context = (project: PromptProject) => {
    const target = connection(project);
    return target ? global.serverCtx(ServerConnection.key(target)) : undefined;
  };
  const [listed, listedActions] = useResource(store.drilled, async project => {
    if (!project) return {
      projectID: "",
      items: []
    };
    return {
      projectID: project.id,
      items: (await context(project)?.sdk.api.worktree.list({
        projectID: project.id!
      }).catch(() => undefined)) ?? project.worktrees ?? []
    };
  });

  // `latest` only skips Suspense once the resource has resolved at least once. Before that it behaves like a plain
  // read, which suspends the dialog and makes it flash on the first drill into a project.
  const listedItems = (project: PromptProject) => {
    if (listed.state !== "ready" && listed.state !== "refreshing") return project.worktrees ?? [];
    const loaded = listed.latest;
    if (!loaded) return project.worktrees ?? [];
    return loaded.projectID === project.id ? loaded.items : project.worktrees ?? [];
  };
  // 监听器绑定的是挂载时的 drilled，依赖写空会让钻进项目后再也不刷新工作区；drilled 变化时重挂。
  useEffect(() => {
    return serverSDK.event.listen(event => {
      if (event.type === "worktree.updated" && event.data.projectID === store.drilled?.id) void listedActions.refetch();
    });
  }, [serverSDK.event, listedActions, store.drilled]);
  const matches = (...values: (string | undefined)[]) => {
    const query = store.query.trim().toLowerCase();
    return !query || values.some(value => value?.toLowerCase().includes(query));
  };

  // 搜索词与项目/工作区列表都在变，三份结果每渲染重算；冻结首渲染会让搜索框输入后列表纹丝不动。
  // One flat list, already ordered used-first by the controller. Remote projects also match their server's name.
  const projectEntries = [...props.picker.project.projects.filter(project => matches(displayName(project), project.worktree, tagged(project.server)?.name)).map(project => ({
    id: projectEntryID(project),
    type: "project" as const,
    project
  })), {
    id: "add",
    type: "add" as const
  }];
  const serverEntries = props.picker.project.servers().filter(server => matches(server.name)).map(server => ({
    id: `server:${server.key}`,
    type: "server" as const,
    server
  }));
  const workspaceEntries = (() => {
    const project = store.drilled;
    if (!project) return [];
    const directories = workspaceSelectionDirectories(project, listedItems(project));
    return [{
      id: "main",
      type: "workspace" as const,
      value: "main",
      directory: project.worktree
    }, {
      id: "create",
      type: "workspace" as const,
      value: "create",
      directory: project.worktree
    }, ...directories.map(directory => ({
      id: `worktree:${directory}`,
      type: "workspace" as const,
      value: directory,
      directory
    }))].filter(entry => matches(workspaceTitle(entry.value), entry.directory));
  })();
  const entries = () => {
    if (store.drilled) return workspaceEntries;
    if (store.picking) return serverEntries;
    return projectEntries;
  };
  const title = () => store.picking ? language.t("session.new.location.servers") : undefined;
  const placeholder = () => {
    if (store.drilled) return language.t("session.new.workspace.search.placeholder");
    if (store.picking) return language.t("session.new.location.servers.search");
    return language.t("session.new.project.search");
  };
  const choosesServer = () => props.picker.project.servers().length > 1;
  command.register("new-session-location", () => [{
    id: "project.open",
    title: language.t("command.project.open"),
    category: language.t("command.category.project"),
    keybind: "mod+o",
    onSelect: () => choose({
      id: "add",
      type: "add"
    })
  }]);
  useEffect(() => {
    const listen = (event: KeyboardEvent) => {
      if (event.isComposing || !command.matches("project.open", event)) return;
      event.preventDefault();
      event.stopPropagation();
      command.trigger("project.open", "keybind");
    };
    document.addEventListener("keydown", listen);
    return () => document.removeEventListener("keydown", listen);
  }, [command]);

  // Every step opens on its first row; the user's choice holds while it stays in the results.
  const typeahead = createTypeahead<LocationEntry>({
    items: entries(),
    key: entry => entry.id,
    onSelect: choose
  });
  const activeEntry = typeahead.activeItem;
  const resultsRef = useRef<HTMLDivElement>(null);
  // The wrapper reserves the result list's height so the 200ms transition has a start and an end. One observer per
  // node, disconnected with it: an inline callback rebuilt it on every parent render and leaked the previous one.
  const heightRef = useElementCallback<HTMLDivElement>(element => {
    const observer = new ResizeObserver(() =>
      element.parentElement?.style.setProperty("height", `${element.getBoundingClientRect().height}px`),
    )
    observer.observe(element)
    return () => observer.disconnect()
  });
  const resultsList = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement | undefined>(undefined);

  // The popover hands focus back to the chips, so the search field takes it when the card mounts.
  useEffect(() => inputRef.current?.focus(), []);
  // 活动行变了才滚动；依赖写死成空数组会让列表永远停在首帧那一行，且内层 useEffect 是非法调用。
  useEffect(() => {
    if (!activeEntry) return;
    const frame = requestAnimationFrame(() => resultsRef.current?.querySelector("[data-active]")?.scrollIntoView({
      block: "nearest"
    }));
    return () => cancelAnimationFrame(frame);
  }, [activeEntry]);
  function workspaceTitle(value: string) {
    // The local row is the current checkout, named by place rather than by the project above it.
    if (value === "main") return language.t("session.new.workspace.triggerLocal");
    if (value === "create") return language.t("workspace.new");
    return getFilename(value);
  }
  function pick() {
    setStore(__prev => produce(__prev, d => {
      d.picking = true;
      d.query = "";
      d.back = {
        query: store.query,
        active: "add"
      };
    }));
    inputRef.current?.focus();
  }
  function back() {
    const active = store.back?.active ?? "add";
    setStore(__prev => produce(__prev, d => {
      d.picking = undefined;
      d.query = store.back?.query ?? "";
      d.back = undefined;
    }));
    typeahead.setActive(active);
    inputRef.current?.focus();
  }
  function choose(entry: LocationEntry | undefined) {
    if (!entry) return;
    if (entry.type === "add" && choosesServer()) {
      pick();
      return;
    }
    if (entry.type === "add") {
      props.picker.finish();
      props.picker.project.add();
      return;
    }
    if (entry.type === "server") {
      props.picker.finish();
      props.picker.project.add(entry.server.key);
      return;
    }
    if (entry.type === "project") {
      props.picker.project.select(entry.project);
      props.picker.finish();
      return;
    }
    const project = store.drilled;
    if (!project) return;
    if (props.picker.project.isSelected(project)) props.picker.workspace.selection.set(entry.value);
    if (!props.picker.project.isSelected(project)) props.picker.project.select(project, entry.value);
    props.picker.state.getState().onWorkspace?.(entry.value);
    props.picker.finish();
  }
  const handleKeyDown = (event: React.KeyboardEvent) => {
    // SAFETY: this handler is only attached to the search TextInput's <input>, so currentTarget is that element.
    const target = event.currentTarget as HTMLInputElement;
    const atEnd = target.selectionStart === target.value.length && target.selectionEnd === target.value.length;
    const atStart = target.selectionStart === 0 && target.selectionEnd === 0;
    const active = activeEntry;
    const forward = language.direction === "rtl" ? "ArrowLeft" : "ArrowRight";
    const backward = language.direction === "rtl" ? "ArrowRight" : "ArrowLeft";
    if (!store.picking) return typeahead.onKeyDown(event.nativeEvent);
    if (event.key === forward && atEnd && active?.type === "add") {
      event.preventDefault();
      pick();
      return;
    }
    if (event.key === backward && atStart || event.key === "Backspace" && !target.value || event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      back();
      return;
    }
    typeahead.onKeyDown(event.nativeEvent);
  };
  return <div className="new-session-location">
      <div className="palette-menu-search">
        <TextInput ref={(el) => { inputRef.current = el ?? undefined }} value={store.query} autoFocus autoComplete="off" spellCheck={false} appearance="large" aria-label={placeholder()} placeholder={placeholder()} leadingIcon={<Icon name="magnifying-glass" />} role="combobox" aria-expanded="true" data-owns-escape={store.picking ? "" : undefined} aria-controls={typeahead.listID} aria-activedescendant={typeahead.activeID} onInput={event => {
        setStore(__prev => produce(__prev, d => {
          d.query = event.currentTarget.value;
        }));
        setSearched(true);
      }} onKeyDown={handleKeyDown} />
      </div>
      <div className="new-session-location-divider" aria-hidden="true" />
      {/* Results resize with the query; the height transition matches the branch card's search. */}
      <div className={clsx("overflow-hidden duration-[200ms] ease-[cubic-bezier(0.645,0.045,0.355,1)] motion-reduce:transition-none", {
      "transition-[height]": searched,
      "transition-none": !searched
    })}>
        <div ref={heightRef}>
          <MenuScroll className="new-session-location-scroll" viewportClass="command-palette-scroll" viewportRef={(element) => { resultsRef.current = element }}>
            <div ref={resultsList} id={typeahead.listID} className="command-palette-results" role="listbox">
              <SelectionIndicator container={() => resultsList.current ?? undefined} selector={".palette-menu-row[data-active]"} attribute="data-active" />
              <div className="command-palette-group">
                {title() && <div className="command-palette-group-title">{title()}</div>}
                {entries().length > 0 ? entries().map((entry, index) => <>
                      {index > 0 && (entry.type === "add" || entry.type === "workspace" && entry.value !== "main" && entry.value !== "create" && ["main", "create"].includes(entries()[index - 1]!.id)) && <div className="new-session-location-action-divider" role="separator" />}
                      <button type="button" id={typeahead.optionID(entry)} className={clsx("command-palette-row palette-menu-row", {
                  "new-session-location-option": entry.type === "add",
                  "new-session-location-workspace": entry.type === "workspace"
                })} data-size="compact" role="option" aria-selected={activeEntry?.id === entry.id} data-active={activeEntry?.id === entry.id ? "" : undefined} onMouseMove={event => {
                  // Ignore hover from a static cursor when keyboard scrolling moves rows underneath it.
                  if (event.movementX === 0 && event.movementY === 0) return;
                  typeahead.setActive(entry.id);
                }} onMouseDown={event => event.preventDefault()} onFocus={() => typeahead.setActive(entry.id)} onClick={() => choose(entry)}>
                        {entry.type === "project" ? <ProjectRow project={entry.project} path={entry.project.worktree} /> : entry.type === "add" ? <>
                            <div className="command-palette-row-main">
                              <Icon name="plus" className="command-palette-row-icon" />
                              <div className="command-palette-row-text">
                                <span className="command-palette-title palette-menu-title">
                                  {language.t("session.new.project.add")}
                                </span>
                              </div>
                            </div>
                            {command.keybindParts("project.open").length && <Keybind keys={command.keybindParts("project.open")} variant="neutral" className="shrink-0" />}
                          </> : entry.type === "server" ? <div className="command-palette-row-main">
                              <Icon name={serverIcon(entry.server)} className="command-palette-row-icon" />
                              <div className="command-palette-row-text">
                                <span className="command-palette-title palette-menu-title">{entry.server.name}</span>
                                {entry.server.hint && <span className="command-palette-description">{entry.server.hint}</span>}
                              </div>
                            </div> : entry.type === "workspace" && store.drilled ? <WorkspaceRow title={workspaceTitle(entry.value)} value={entry.value} description={entry.value === "create" ? language.t("session.new.workspace.new.tooltip") : entry.directory} /> : null}
                      </button>
                    </>) :
              // The worktree list may still be loading; hold the row's height without flashing a label.
              <div className={clsx("command-palette-state", {
                invisible: !!store.drilled && listed.loading
              })}>
                    {language.t("palette.empty")}
                  </div>}
              </div>
            </div>
          </MenuScroll>
        </div>
      </div>
    </div>;
}
function ProjectRow(props: {
  project: PromptProject;
  path: string;
}) {
  return <div className="command-palette-row-main">
      <ProjectFolder className="shrink-0" />
      <div className="command-palette-row-text">
        <span className="new-session-location-name">
          <span className="command-palette-title palette-menu-title">{displayName(props.project)}</span>
          <ServerTag server={props.project.server} />
        </span>
        <span className="command-palette-description" dir="ltr">
          {props.path}
        </span>
      </div>
    </div>;
}

/** The server a project lives on; projects on the current server have none. */
function ServerTag(props: {
  server?: PromptServer;
}) {
  const server = tagged(props.server)
  if (!server) return null
  return <Badge className="new-session-location-tag" variant="subtle" title={server.label}>
        <Icon name={serverIcon(server)} size="small" />
        <span>{server.name}</span>
      </Badge>;
}
function workspaceIcon(value: string) {
  if (value === "main") return "monitor";
  if (value === "create") return "plus";
  return "outline-worktree";
}
function WorkspaceRow(props: {
  title: string;
  value: string;
  description: string;
}) {
  return <>
      <div className="command-palette-row-main">
        <Icon name={workspaceIcon(props.value)} className="command-palette-row-icon" />
        <div className="command-palette-row-text">
          <span className="command-palette-title palette-menu-title">{props.title}</span>
          <span className="command-palette-description" dir="ltr">
            {props.description}
          </span>
        </div>
      </div>
    </>;
}
function projectEntryID(project: PromptProject) {
  return `project:${project.server?.key ?? ""}:${project.worktree}`;
}
function tagged(server?: PromptServer) {
  return server?.kind === "current" ? undefined : server;
}
function serverIcon(server: PromptServer) {
  if (server.kind === "current") return "monitor";
  return server.kind === "plugin" ? "terminal" : "globe";
}
