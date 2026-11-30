/** @jsxImportSource react */
import { useCommand } from "@/shell/commands/command";
import { useLayout } from "@/shell/state/layout";
import { useLanguage } from "@/runtime/i18n/language";
import { useServers } from "@/runtime/server/registry";
import { displayName } from "@aicraft/ui/project-avatar";
import { sessionLabel } from "@/session/title";
import { useEffect, useMemo } from "react";
import type { HomeController } from "../model";
import { homeSessionSearchKey, type HomeSessionRecord, type HomeSessionsController } from "./controller";
import { looksLikeSessionID } from "@/session/search";
import { useStoreState } from "@/runtime/persistence/set-store";
type HomeSessionSearchSource = Pick<HomeSessionsController, "data" | "session">;
export function createHomeSessionSearchController(home: HomeController, sessions: HomeSessionSearchSource) {
  const command = useCommand();
  const language = useLanguage();
  const layout = useLayout();
  const servers = useServers();
  const [state, setState] = useStoreState<{
    value: string;
    focused: boolean;
    highlighted: string;
    exact: HomeSessionRecord | undefined;
    lookingUp: boolean;
  }>({
    value: "",
    focused: false,
    highlighted: "",
    exact: undefined,
    lookingUp: false
  });
  let lookup = 0;
  let root: HTMLDivElement | undefined;
  let input: HTMLInputElement | undefined;
  let list: HTMLDivElement | undefined;
  const query = useMemo(() => state.value.trim(), []);
  const results = useMemo(() => {
    const value = query.toLowerCase();
    if (!value) return [];
    const records = sessions.data.searchRecords.filter(record => `${sessionLabel(record.session)} ${record.projectName}`.toLowerCase().includes(value));
    if (!state.exact || records.some(record => record.session.id === state.exact?.session.id)) return records;
    return [state.exact, ...records];
  }, [query]);
  const active = useMemo(() => {
    const records = results;
    if (records.some(record => homeSessionSearchKey(record) === state.highlighted)) return state.highlighted;
    return records[0] ? homeSessionSearchKey(records[0]) : "";
  }, [results]);
  const open = useMemo(() => state.focused && query.length > 0, [query]);
  const placeholder = useMemo(() => {
    const project = home.project.selected;
    if (project) return language.t("home.sessions.search.placeholder.scoped", {
      scope: displayName(project)
    });
    if (home.server.list().length > 1) {
      const conn = home.server.focused;
      if (conn) return language.t("home.sessions.search.placeholder.scoped", {
        scope: servers.label(conn)
      });
    }
    return language.t("home.sessions.search.placeholder");
  }, []);
  useEffect(() => {
    const listen = (event: PointerEvent) => {
      if (!open) return;
      const target = event.target;
      if (!(target instanceof Node) || root?.contains(target)) return;
      close();
    };
    document.addEventListener("pointerdown", listen);
    return () => document.removeEventListener("pointerdown", listen);
  }, [open]);
  useEffect(() => {
    return () => lookup++;
  }, []);
  useEffect(() => {
    if (layout.home.searchFocus.take()) focus();
  }, []);

  // Home's Find focuses its session search, so Settings > Shortcuts lists one Find and one Search sessions.
  command.register("home.search", () => [{
    id: "session.search",
    title: language.t("session.search.placeholder"),
    keybind: "mod+f",
    hidden: true,
    onSelect: focus
  }]);
  function focus() {
    input?.focus();
    setState("focused", true);
  }
  function close() {
    lookup++;
    setState({
      value: "",
      focused: false,
      exact: undefined,
      lookingUp: false
    });
  }
  function update(value: string) {
    const current = ++lookup;
    const sessionID = value.trim();
    setState({
      value,
      highlighted: "",
      exact: undefined,
      lookingUp: false
    });
    if (!looksLikeSessionID(sessionID)) return;
    setState("lookingUp", true);
    void sessions.session.lookup(sessionID).then(record => {
      if (current !== lookup) return;
      setState({
        exact: record,
        lookingUp: false
      });
    }, () => {
      if (current !== lookup) return;
      setState("lookingUp", false);
    });
  }
  function select(record: HomeSessionRecord, options?: {
    background?: boolean;
  }) {
    sessions.session.open(record.session, options);
    if (!options?.background) close();
  }
  return {
    query: {
      value: () => state.value,
      placeholder,
      open,
      focus,
      input: update,
      close
    },
    result: {
      loading: () => sessions.data.state.status === "loading" || state.lookingUp,
      list: results,
      active,
      noResultsLabel: () => language.t("home.sessions.search.noResults", {
        query: query
      }),
      highlight: (record: HomeSessionRecord) => setState("highlighted", homeSessionSearchKey(record)),
      move: (delta: number) => {
        const records = results;
        if (records.length === 0) return;
        const index = records.findIndex(record => homeSessionSearchKey(record) === active);
        const next = ((index === -1 ? 0 : index) + delta + records.length) % records.length;
        setState("highlighted", homeSessionSearchKey(records[next]));
        list?.querySelector<HTMLElement>(`[data-key="${state.highlighted}"]`)?.scrollIntoView({
          block: "nearest"
        });
      },
      select,
      selectActive: () => {
        const record = results.find(item => homeSessionSearchKey(item) === active);
        if (record) select(record);
      }
    },
    element: {
      setRoot: (element: HTMLDivElement) => root = element,
      setInput: (element: HTMLInputElement) => input = element,
      setList: (element: HTMLDivElement) => list = element
    }
  };
}
export type HomeSessionSearchController = ReturnType<typeof createHomeSessionSearchController>;
