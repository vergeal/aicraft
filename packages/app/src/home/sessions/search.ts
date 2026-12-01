/** @jsxImportSource react */
import { useCommand } from "@/shell/commands/command";
import { useLayout } from "@/shell/state/layout";
import { useLanguage } from "@/runtime/i18n/language";
import { useServers } from "@/runtime/server/registry";
import { displayName } from "@aicraft/ui/project-avatar";
import { sessionLabel } from "@/session/title";
import { useCallback, useEffect, useRef } from "react";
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

  // A lookup is dropped when its sequence number is no longer current, so the counter must survive renders.
  const lookup = useRef(0);
  const root = useRef<HTMLDivElement | null>(null);
  const input = useRef<HTMLInputElement | null>(null);
  const list = useRef<HTMLDivElement | null>(null);
  // Each of these reads the component's own state or the live session list, so it is derived per render. Memoizing
  // them on the wrong dependencies is what froze the query and the placeholder at their first value.
  const query = state.value.trim();

  const results = (() => {
    const value = query.toLowerCase();

    if (!value) return [];

    const records = sessions.data.searchRecords.filter(record =>
      `${sessionLabel(record.session, language.t)} ${record.projectName}`.toLowerCase().includes(value),
    );

    if (!state.exact || records.some(record => record.session.id === state.exact?.session.id)) return records;

    return [state.exact, ...records];
  })();

  const active = results.some(record => homeSessionSearchKey(record) === state.highlighted)
    ? state.highlighted
    : results[0]
      ? homeSessionSearchKey(results[0])
      : "";

  const open = state.focused && query.length > 0;

  const placeholder = (() => {
    const project = home.project.selected;

    if (project) return language.t("home.sessions.search.placeholder.scoped", { scope: displayName(project) });

    if (home.server.list().length > 1) {
      const conn = home.server.focused;

      if (conn) return language.t("home.sessions.search.placeholder.scoped", { scope: servers.label(conn) });
    }

    return language.t("home.sessions.search.placeholder");
  })();

  useEffect(() => {
    const listen = (event: PointerEvent) => {
      if (!open) return;
      const target = event.target;

      if (!(target instanceof Node) || root.current?.contains(target)) return;
      close();
    };

    document.addEventListener("pointerdown", listen);

    return () => document.removeEventListener("pointerdown", listen);
  }, [open]);
  useEffect(() => {
    return () => {
      lookup.current++;
    };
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
    input.current?.focus();
    setState("focused", true);
  }

  function close() {
    lookup.current++;
    setState({
      value: "",
      focused: false,
      exact: undefined,
      lookingUp: false
    });
  }

  function update(value: string) {
    const current = ++lookup.current;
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
      if (current !== lookup.current) return;
      setState({
        exact: record,
        lookingUp: false
      });
    }, () => {
      if (current !== lookup.current) return;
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
      value: state.value,
      placeholder,
      open,
      focus,
      input: update,
      close
    },
    result: {
      loading: sessions.data.state.status === "loading" || state.lookingUp,
      list: results,
      active,
      noResultsLabel: language.t("home.sessions.search.noResults", { query }),
      highlight: (record: HomeSessionRecord) => setState("highlighted", homeSessionSearchKey(record)),
      move: (delta: number) => {
        const records = results;

        if (records.length === 0) return;
        const index = records.findIndex(record => homeSessionSearchKey(record) === active);
        const next = ((index === -1 ? 0 : index) + delta + records.length) % records.length;
        setState("highlighted", homeSessionSearchKey(records[next]));
        list.current?.querySelector<HTMLElement>(`[data-key="${state.highlighted}"]`)?.scrollIntoView({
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
      // Stable ref callbacks: a fresh arrow per render makes React detach and re-attach the node each commit.
      setRoot: useCallback((element: HTMLDivElement | null) => {
        root.current = element;
      }, []),
      setInput: useCallback((element: HTMLInputElement | null) => {
        input.current = element;
      }, []),
      setList: useCallback((element: HTMLDivElement | null) => {
        list.current = element;
      }, [])
    }
  };
}

export type HomeSessionSearchController = ReturnType<typeof createHomeSessionSearchController>;
