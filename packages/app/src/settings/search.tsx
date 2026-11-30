/** @jsxImportSource react */
import { useEffect, useRef, useState } from "react";
import { useResizeObserver } from "@aicraft/ui/react";
import { useMediaQuery } from "@/settings/media-query";
import { Icon } from "@aicraft/ui/icon";
import { SearchHighlight, SearchList, type SearchListHandle } from "@aicraft/ui/search-list";
import { Slash } from "@aicraft/ui/slash";
import { TextInput } from "@aicraft/ui/text-input";
import { useLanguage } from "@/runtime/i18n/language";
import { usePlatform } from "@/runtime/platform/platform";
import { useGlobal } from "@/runtime/server/runtime";
import { ProjectFolder } from "@aicraft/ui/project-folder";
import { useCommand } from "@/shell/commands/command";
import { useSettingsServers } from "./servers/inventory";
import { useSettingsSurface } from "./surface";
import { rankSettings, type SettingsSearchResult } from "./search-results";
import { settingsSearchIndex } from "./search-index";
import { SettingsSearchEmpty } from "./search-empty";
import "./search.css"
export function SettingsSearch() {
  const language = useLanguage();
  const command = useCommand();
  const servers = useSettingsServers();
  const surface = useSettingsSurface();
  const search = surface.search;
  const [state, setState] = useState({
    narrow: false,
    overflow: {
      start: false,
      end: false
    }
  });
  const root = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const list = useRef<SearchListHandle<SettingsSearchResult> | null>(null);
  const updateOverflow = () => {
    const field = input.current;
    if (!field) return;
    const offset = Math.abs(field.scrollLeft);
    setState((d) => ({
      ...d,
      overflow: {
        start: offset > 1,
        end: field.scrollWidth - field.clientWidth - offset > 1
      }
    }));
  };
  useEffect(updateOverflow, [search.state.query]);
  const screen = root.current?.closest<HTMLElement>(".settings-screen");
  useResizeObserver(() => [input.current], updateOverflow);

  // The narrow layout drops the result preview; the breakpoint matches the
  // stylesheet's, so the two cannot disagree about which layout is on screen.
  useEffect(() => {
    if (!screen) return;
    setState((d) => ({ ...d, narrow: screen.clientWidth < 800 }));
  }, [screen]);
  command.register("settings.search", () => [{
    id: "settings.search.focus",
    title: language.t("settings.search.placeholder"),
    keybind: "mod+f",
    hidden: true,
    onSelect: () => {
      // A root pick in a wide window closes the results but keeps focus, so focusing again would not reopen them.
      search.expand();
      input.current?.focus({
        preventScroll: true
      });
      input.current?.select();
    }
  }]);
  const catalog = createSettingsSearchCatalog();
  // Read during render: the query arrives from the search store after mount, so a memo answered the first, empty one.
  const matches = rankSettings(search.state.query, catalog);
  const category = (item: SettingsSearchResult) => item.topLevel ? "settings.search.group.pages" : !item.entity ? "settings.search.group.settings" : item.project ? "settings.search.group.projects" : "settings.search.group.servers";

  // A category's rows stay together, whichever of its groups ranks first, so its header shows once.
  const shown = (() => {
    const top = matches.slice(0, 60);
    const order = [...new Set(top.map(category))];
    return order.flatMap(key => top.filter(item => category(item) === key));
  })();
  const iconGroups = new Set(shown.filter(item => item.topLevel || item.projectInfo).map(category));
  const group = (item: SettingsSearchResult) => {
    if (item.entity && !item.project) return "";
    if (!item.server || servers().length > 1) return item.owner;
    return item.projectName ?? "";
  };
  const expanded = () => !!search.state.query.trim() && (!state.narrow || search.state.expanded);
  const select = (item: SettingsSearchResult) => {
    list.current?.setActive(item.id);

    // A wide layout keeps the results beside the page, so the keys stay with them.
    if (item.view.type === "root" && !state.narrow) input.current?.focus({
      preventScroll: true
    });
    surface.search.open(item.view, item.id);
    if (state.narrow && item.view.type === "root") {
      input.current?.blur();
      root.current?.closest<HTMLElement>(".settings-screen")?.focus({
        preventScroll: true
      });
    }
  };
  const clear = () => {
    search.clear();
    input.current?.focus();
  };
  return <div ref={root} className="settings-search" data-empty={!search.state.query.trim()}>
      <SearchList query={search.state.query} onQuery={query => search.input(query)} placeholder={language.t("settings.search.placeholder")} label={language.t("settings.search.results")} open={expanded()} popover={state.narrow} items={shown} itemKey={item => item.id} section={item => `${category(item)}\u0000${group(item)}`} header={item => <>
            <span className="shrink-0">{language.t(category(item))}</span>
            {group(item) && <>
                <Slash gap={0} />
                <bdi dir="auto" className="min-w-0 truncate">
                  {group(item)}
                </bdi>
              </>}
          </>} empty={<SettingsSearchEmpty query={search.state.query} onClear={clear} />} footer={matches.length > shown.length ? language.t("settings.search.refine") : undefined} scrollTop={search.state.scrollTop} onScroll={top => search.scroll(top)} ref={handle => {
      list.current = handle;
      handle.setActive(search.state.highlighted || undefined);
    }} onActive={item => item && search.highlight(item.id)} onSelect={select} onKeyDown={event => {
      if (event.key === "Escape" && search.state.query) {
        event.preventDefault();
        event.stopPropagation();
        clear();
        return;
      }
      if (!expanded() && search.state.query.trim() && (event.key === "ArrowDown" || event.key === "ArrowUp") && !event.shiftKey && !event.ctrlKey && !event.altKey && !event.metaKey) {
        event.preventDefault();
        search.expand();
      }
    }} field={field => <TextInput {...field} ref={input} type="search" value={search.state.query} leadingIcon={<Icon name="magnifying-glass" size="small" />} placeholder={language.t("settings.search.placeholder")} aria-label={language.t("settings.search.placeholder")} data-overflow-start={state.overflow.start} data-overflow-end={state.overflow.end} showClearButton clearIcon="circle-xmark" onClearClick={clear} onFocus={() => search.expand()} onScroll={updateOverflow} spellCheck={false} autoComplete="off" />}>
        {(item, row) => {
          const result = item()
          const icon = result.topLevel ? result.icon : undefined
          const label = result.page === result.title && !result.owner
            ? result.title
            : language.t(result.page === result.title ? "settings.search.page" : result.owner ? "settings.search.result" : "settings.search.result.unscoped", {
                title: result.title,
                scope: result.owner,
                page: result.page
              })
          return <button type="button" {...row} tabIndex={-1} aria-label={label} aria-current={search.state.selected === result.id ? "location" : undefined} data-setting-target={result.view.target} data-result-id={result.id} title={[result.owner, result.page].filter(Boolean).join(" › ")}>
              <span className="flex min-w-0 items-center gap-2 text-[13px] font-[400] leading-text-compact tracking-[-0.04px]">
                {iconGroups.has(category(result)) && <span className="flex size-4 shrink-0 items-center justify-center text-v2-icon-icon-muted">
                    {result.projectInfo ? <ProjectFolder className="shrink-0" aria-hidden="true" /> : icon && <Icon name={icon} />}
                  </span>}
                <bdi dir="auto" className="min-w-0 truncate text-v2-text-text-base">
                  <SearchHighlight text={result.title} />
                </bdi>
                {result.page !== result.title && !(result.entity && result.project) && <span className="min-w-0 truncate text-v2-text-text-muted">{result.page}</span>}
              </span>
            </button>
        }}
      </SearchList>
    </div>;
}

/** The settings search index for the current platform, servers, and plugins. */
export function createSettingsSearchCatalog() {
  const language = useLanguage();
  const platform = usePlatform();
  const global = useGlobal();
  const servers = useSettingsServers();
  const surface = useSettingsSurface();
  const mobile = useMediaQuery("(max-width: 767px)");
  // Read during render: connections and projects arrive from the server after mount, so a memo froze an empty index.
  const inventory = servers().map(server => {
    const context = server.connection ? global.serverCtx(server.key) : undefined;
    return {
      ...server,
      connected: context?.sdk.connection.status() === "connected",
      projects: context ? context.projects.list : []
    };
  });
  return settingsSearchIndex({
    servers: inventory,
    selected: surface.server?.key,
    desktop: platform.platform === "desktop",
    browser: platform.platform === "desktop",
    mobile: mobile,
    translate: language.t,
    plugins: surface.plugins.items
  });
}
