/** @jsxImportSource react */
import type { ScheduleInfo } from "@aicraft/client/promise";
import { useDialog } from "@aicraft/ui/context/dialog";
import { Dialog, DialogBody, DialogTitle } from "@aicraft/ui/dialog";
import { FileIcon } from "@aicraft/ui/file-icon";
import { Icon } from "@aicraft/ui/icon";
import type { IconName } from "@aicraft/ui/icons/catalog";
import { Loader } from "@aicraft/ui/loader";
import { displayName } from "@aicraft/ui/project-avatar";
import { SearchProvider } from "@aicraft/aix/gui";
import { SearchHighlight, SearchList, type SearchListRow } from "@aicraft/ui/search-list";
import { getDirectory, getFilename } from "@aicraft/util/path";
import { useNavigate } from "react-router";
import { startTransition, useEffect, useRef, useState, ReactNode } from "react";import { useQueryClient } from "@tanstack/react-query";
import { createStore } from "@aicraft/ui/state"
import { useStoreOnce, useStoreValue } from "@aicraft/ui/state/react"
import { useInbox } from "@/inbox/context";
import { useKnowledgeLibraries } from "@/knowledge/store";
import { useLanguage } from "@/runtime/i18n/language";
import { usePluginAttachment } from "@/runtime/plugin/host-apis";
import { usePluginItems } from "@/runtime/plugin/host";
import { isServerFailed } from "@/runtime/server/health-machine";
import { ServerConnection, useServers } from "@/runtime/server/registry";
import { useGlobal } from "@/runtime/server/runtime";
import { useScheduled } from "@/scheduled/context";
import { taskName } from "@/scheduled/describe";
import { errorMessage } from "@/shell/layout/helpers";
import { showToast } from "@/shell/notifications/toast";
import { useLayout } from "@/shell/state/layout";
import { useTabs } from "@/shell/tabs/tabs";
import { getRelativeTime } from "@/shell/time";
import { createCommandPaletteFileOpener, createKnownServerSessions, createServerSessionEntries, type CommandPaletteEntry } from "./palette";
import "./spotlight.css"

/** Per-group caps: Spotlight answers a query, it does not page through a whole history. */
const SESSION_LIMIT = 8;

const MESSAGE_LIMIT = 8;

const KNOWLEDGE_LIMIT = 6;

const FILE_LIMIT = 8;

/** Every plugin provider answers with at most this many results, so one source cannot push the rest out of view. */
const PLUGIN_LIMIT = 6;

type SessionTarget = {
  server: ServerConnection.Key;
  sessionID: string;
  directory: string;
  project?: CommandPaletteEntry["project"];
  archived: boolean;
};

type SpotlightItem = {
  id: string;
  category: string;
  title: string;
  snippet?: string;
  meta?: string;
} & (({
  type: "session";
} & SessionTarget) | ({
  type: "message";
} & SessionTarget) | {
  type: "file";
  path: string;
  directory: string;
  server: ServerConnection.Key;
} | {
  type: "knowledge";
  libraryID: string;
} | {
  type: "library";
  libraryID: string;
} | {
  type: "inbox";
  key: string;
} | {
  type: "schedule";
  taskID: string;
} | {
  type: "project";
  server: ServerConnection.Key;
  directory: string;
} | {
  type: "plugin";
  icon?: IconName;
  run: () => void;
});

/**
 * The global search behind Ctrl+K: sessions (archived ones included), chat text, knowledge, inbox items, scheduled
 * tasks and projects. It opens as an empty field and shows nothing until the user types, which keeps it a place to
 * ask rather than a launcher that lists every destination.
 */
export function Spotlight() {
  const dialog = useDialog();
  const global = useGlobal();
  const registry = useServers();
  const language = useLanguage();
  const tabs = useTabs();
  const navigate = useNavigate();
  const layout = useLayout();
  const inbox = useInbox();
  const scheduled = useScheduled();
  const libraries = useKnowledgeLibraries();
  const attachment = usePluginAttachment();
  const queryClient = useQueryClient();
  const openFile = createCommandPaletteFileOpener();

  const storeRef = useStoreOnce(() =>
    createStore({
      query: "",
    }),
  );

  // Subscribed, not read: the search box renders `store.query`, and `liveStore` hands back the value without
  // subscribing, so typing updated the store and repainted nothing.
  const store = useStoreValue(storeRef);
  const query = store.query.trim();

  // A tag tells same-named results apart only when there is more than one server to tell apart.
  const tagOf = (conn: ServerConnection.Any) => registry.visible.length < 2 ? undefined : registry.tag(conn);

  const targets = registry.visible.flatMap(conn => {
    const key = ServerConnection.key(conn);
    const ctx = global.serverCtx(key);

    if (!ctx || isServerFailed(global.servers.health[key])) return [];

    return [{
      key,
      ctx,
      tag: tagOf(conn)
    }];
  });

  const sessions = targets.flatMap(({
    key,
    ctx
  }) => [false, true].map(archived => ({
    archived,
    loader: createServerSessionEntries({
      server: key,
      archived,
      known: archived
        ? () => ctx.data.session.list().filter((session) => !session.subagent)
        : createKnownServerSessions(() => ctx, queryClient),
      projects: () => ctx.projects.list,
      load: (search, signal) => ctx.sdk.api.session.list({
        subagent: false,
        search,
        archived,
        limit: 50
      }, {
        signal
      }),
      get: (sessionID, signal) => ctx.sdk.api.session.get({
        sessionID
      }, {
        signal
      }),
      untitled: () => language.t("command.session.new"),
      category: () => language.t("spotlight.group.sessions"),
      recentCategory: () => language.t("spotlight.group.sessions")
    })
  })));

  // Files open in the side panel of the session on screen, so the group exists only while one is routed.
  // Read every render: `attachment.current` is a live value, and a frozen copy pinned the very first render.
  const fileTarget = (() => {
    const session = attachment.current;

    if (!session) return;
    const key = ServerConnection.Key.make(session.server.id);
    const ctx = global.serverCtx(key);

    if (!ctx) return;

    return {
      key,
      ctx,
      directory: session.directory
    };
  })();

  // Plugin sources answer beside the app's own groups: each one searches its own content and opens its own result.
  // Subscribed, not snapshotted: a provider that registers while Spotlight is open has to answer too.
  const providers = usePluginItems(SearchProvider).slice().sort((left, right) => (left.value.order ?? 0) - (right.value.order ?? 0));

  // Every remote group in one hook call. The directory is part of the file key, so a result fetched for another
  // workspace is never shown while the next directory loads.
  const remote = useRemoteQueries<SpotlightItem>(query, [
    ...targets.flatMap(({
      key,
      ctx
    }) => [{
      key: `messages:${key}`,
      load: (text: string, signal: AbortSignal) => ctx.sdk.api.experimental.search.messages({
        query: text,
        limit: MESSAGE_LIMIT
      }, {
        signal
      }).then(hits => hits.map((hit): SpotlightItem => ({
        id: `message:${key}:${hit.messageID}`,
        type: "message",
        category: language.t("spotlight.group.messages"),
        title: hit.sessionTitle || language.t("command.session.new"),
        snippet: hit.snippet,
        meta: getRelativeTime(new Date(hit.time).toISOString(), language.t),
        server: key,
        sessionID: hit.sessionID,
        directory: hit.directory,
        archived: hit.archived
      }))),
    }, {
      key: `knowledge:${key}`,
      load: (text: string, signal: AbortSignal) => ctx.sdk.api.experimental["server.knowledge"].search({
        query: text,
        limit: KNOWLEDGE_LIMIT
      }, {
        signal
      }).then(hits => hits.map((hit): SpotlightItem => ({
        id: `knowledge:${key}:${hit.libraryID}:${hit.path}:${hit.ordinal}`,
        type: "knowledge",
        category: language.t("spotlight.group.knowledge"),
        title: hit.name || hit.path,
        snippet: hit.text,
        meta: hit.libraryName,
        libraryID: hit.libraryID
      }))),
    }]),
    ...(fileTarget ? [{
      key: `files:${fileTarget.key}:${fileTarget.directory}`,
      load: (text: string, signal: AbortSignal) => fileTarget.ctx.sdk.api.file.find({
        location: {
          directory: fileTarget.directory
        },
        query: text,
        type: "file",
        limit: FILE_LIMIT
      }, {
        signal
      }).then(result => result.data.map((entry): SpotlightItem => ({
        id: `file:${fileTarget.key}:${entry.path}`,
        type: "file",
        category: language.t("spotlight.group.files"),
        title: getFilename(entry.path),
        snippet: getDirectory(entry.path) || entry.path,
        path: entry.path,
        directory: fileTarget.directory,
        server: fileTarget.key
      }))),
    }] : []),
    ...(providers.length ? [{
      key: "plugins",
      load: (text: string, signal: AbortSignal) => Promise.all(providers.map(item => Promise.resolve().then(() => item.value.search({
        query: text,
        signal
      })).then(results => results.slice(0, PLUGIN_LIMIT).map((result): SpotlightItem => ({
        id: `plugin:${item.plugin}:${item.value.id}:${result.id}`,
        type: "plugin",
        category: item.value.title,
        title: result.title,
        snippet: result.description,
        icon: result.icon ?? item.value.icon,
        run: () => result.run()
      })))
      // One provider's failure drops only its own results from this query.
      .catch((): SpotlightItem[] => []))).then(groups => groups.flat()),
    }] : []),
  ]);

  const messages = targets.flatMap(({ key }) => remote[`messages:${key}`] ?? []);
  const knowledge = targets.flatMap(({ key }) => remote[`knowledge:${key}`] ?? []);
  const fileItems = fileTarget ? (remote[`files:${fileTarget.key}:${fileTarget.directory}`] ?? []) : [];
  const pluginSearch = remote.plugins ?? [];

  // Every group below is derived during render: the live stores they read (inbox, schedules, projects, the tab
  // session index) change after the first render, and an empty-dependency memo froze the first render's empty lists.
  const libraryItems = (() => {
    const text = query;

    if (!text) return [];

    return libraries.libraries().filter(library => matches([library.name, library.summary, library.description], text)).map((library): SpotlightItem => ({
      id: `library:${library.id}`,
      type: "library",
      category: language.t("spotlight.group.libraries"),
      title: library.name,
      snippet: library.summary || library.description,
      libraryID: library.id
    }));
  })();

  const inboxItems = (() => {
    const text = query;

    if (!text) return [];

    return inbox.items.filter((item) => matches([item.title, item.summary, item.source.name], text)).map((item): SpotlightItem => ({
      id: `inbox:${item.key}`,
      type: "inbox",
      category: language.t("spotlight.group.inbox"),
      title: item.title,
      snippet: item.summary,
      key: item.key
    }));
  })();

  const scheduleItems = (() => {
    const text = query;

    if (!text) return [];

    return scheduled.tasks.filter(task => matches([taskName(task, language), promptOf(task)], text)).map((task): SpotlightItem => ({
      id: `schedule:${task.id}`,
      type: "schedule",
      category: language.t("spotlight.group.scheduled"),
      title: taskName(task, language),
      snippet: promptOf(task),
      taskID: task.id
    }));
  })();

  const projectItems = (() => {
    const text = query;

    if (!text) return [];

    return targets.flatMap(({
      key,
      ctx,
      tag
    }) => ctx.projects.list.flatMap((project): SpotlightItem[] => {
      if (!matches([project.name, project.worktree], text)) return [];

      return [{
        id: `project:${key}:${project.worktree}`,
        type: "project",
        category: language.t("spotlight.group.projects"),
        title: displayName(project) || getFilename(project.worktree),
        snippet: project.worktree,
        meta: tag,
        server: key,
        directory: project.worktree
      }];
    }));
  })();

  // Derived every render: the session loaders' own indexes fill in as sessions load, so a memo would keep the
  // first keystroke's (empty) list.
  const items = (() => {
    const text = query;

    if (!text) return [];

    const sessionItems = sessions.flatMap(({
      loader,
      archived
    }) => loader.items(text).flatMap(entry => toSessionItem(entry, archived, language))).slice(0, SESSION_LIMIT);

    return [...sessionItems, ...messages.flat().slice(0, MESSAGE_LIMIT), ...fileItems.slice(0, FILE_LIMIT), ...knowledge.flat().slice(0, KNOWLEDGE_LIMIT), ...libraryItems, ...inboxItems, ...scheduleItems, ...projectItems, ...pluginSearch];
  })();

  const openSession = (target: SessionTarget) => {
    const ctx = global.serverCtx(target.server);

    if (!ctx) return;

    const open = () => {
      ctx.projects.touch(target.project?.worktree ?? target.directory);
      void startTransition(() => tabs.select(tabs.addSessionTab({
        server: target.server,
        sessionId: target.sessionID
      })));
    };

    if (!target.archived) return open();

    // An archived Session rejoins the sidebar once it is active again.
    void ctx.sdk.api.session.update({
      sessionID: target.sessionID,
      archived: false
    }).then(async () => {
      ctx.data.session.remember(await ctx.sdk.api.session.get({
        sessionID: target.sessionID
      }));
      open();
    }).catch(cause => showToast({
      title: language.t("common.requestFailed"),
      description: errorMessage(cause, language.t("common.requestFailed"))
    }));
  };

  const open = (item: SpotlightItem) => {
    dialog.close();

    switch (item.type) {
      case "session":
      case "message":
        return openSession(item);
      case "file":
        return openFile(item.path);
      case "knowledge":
      case "library":
        layout.destination.knowledge.setLibrary(item.libraryID);

        return navigate("/knowledge");
      case "inbox":
        layout.destination.inbox.setSelected(item.key);

        return navigate("/inbox");
      case "schedule":
        layout.destination.scheduled.setSelected(item.taskID);

        return navigate("/scheduled");
      case "project":
        global.serverCtx(item.server)?.projects.touch(item.directory);
        layout.home.setSelection({
          server: item.server,
          directory: item.directory
        });

        return navigate("/");
      case "plugin":
        // A provider's own result cannot break the dialog: report it like any other contribution failure.
        try {
          item.run();
        } catch (cause) {
          console.error("[plugin] search result", cause);
        }

        return;
    }
  };

  const empty = () => false ? <SpotlightState icon={<Loader className="size-4" />} text={language.t("common.loading")} /> : <SpotlightState icon={<Icon name="magnifying-glass" className="size-4" />} text={language.t("spotlight.empty", {
    query: query
  })} />;

  return <Dialog className="spotlight" size="normal" fit>
      <div className="sr-only">
        <DialogTitle>{language.t("spotlight.search.placeholder")}</DialogTitle>
      </div>
      <DialogBody className="spotlight-body" flush>
        <SearchList query={store.query} onQuery={(text) => {
          storeRef.setState({ query: text })
        }} placeholder={language.t("spotlight.search.placeholder")} open={!!query} items={items} itemKey={item => item.id} section={item => item.category} header={item => item.category} empty={empty()} footer={<span>{language.t("spotlight.hint")}</span>} onSelect={open} onClose={() => dialog.close()} onKeyDown={event => {
        if (event.defaultPrevented || event.key !== "Escape") return;
        event.preventDefault();
        dialog.close();
      }}>
          {(item, row) => <SpotlightRow row={row} item={item()} />}
        </SearchList>
      </DialogBody>
    </Dialog>;
}

function SpotlightRow(props: {
  row: SearchListRow;
  item: SpotlightItem;
}) {
  const file = props.item.type === "file" ? props.item : undefined

  return <button type="button" className="spotlight-row" {...props.row}>
      {file && <>
              <FileIcon node={{
        path: file.path,
        type: "file"
      }} className="spotlight-row-icon size-4" />
              <span className="spotlight-file-path" dir="ltr">
                <span className="spotlight-file-dir">
                  <SearchHighlight text={getDirectory(file.path)} />
                </span>
                <span className="spotlight-file-name">
                  <SearchHighlight text={getFilename(file.path)} />
                </span>
              </span>
            </>}
      {!file && <span className="spotlight-row-text">
          <span className="spotlight-row-title">{props.item.title}</span>
          {props.item.snippet && <span className="spotlight-row-snippet">{props.item.snippet}</span>}
        </span>}
      {props.item.meta && <span className="spotlight-row-meta">{props.item.meta}</span>}
    </button>;
}

function SpotlightState(props: {
  icon: ReactNode;
  text: string;
}) {
  return <div className="spotlight-state">
      <span data-slot="spotlight-state-icon" aria-hidden="true">
        {props.icon}
      </span>
      <span>{props.text}</span>
    </div>;
}

function toSessionItem(entry: CommandPaletteEntry, archived: boolean, language: ReturnType<typeof useLanguage>): SpotlightItem[] {
  if (!entry.server || !entry.sessionID || !entry.directory) return [];

  return [{
    id: entry.id,
    type: "session",
    category: language.t("spotlight.group.sessions"),
    title: entry.title,
    snippet: entry.description,
    meta: archived ? language.t("spotlight.archived") : entry.updated ? getRelativeTime(new Date(entry.updated).toISOString(), language.t) : undefined,
    server: entry.server,
    sessionID: entry.sessionID,
    directory: entry.directory,
    project: entry.project,
    archived
  }];
}

function matches(values: Array<string | undefined>, query: string) {
  const needle = query.toLocaleLowerCase();

  return values.some(value => value?.toLocaleLowerCase().includes(needle));
}

function promptOf(task: ScheduleInfo) {
  return task.action.type === "prompt" ? task.action.prompt : "";
}

/**
 * The remote groups of one keystroke: every source in `sources` is asked in parallel, and each answer goes under
 * its own key.
 *
 * This is one hook at the top of the component on purpose. It used to be one `createQueryResource` per source
 * built inside a `flatMap` over the visible servers, which is a hook call inside a loop: the hook count then
 * followed the server count, and React threw as soon as a server connected or disconnected. The source list is
 * still derived per render (`load` closures capture the live clients), so the effect keys on the source keys and
 * the query instead of on the closures' identity.
 */
function useRemoteQueries<T>(query: string, sources: readonly { key: string; load: (query: string, signal: AbortSignal) => Promise<T[]> }[]) {
  const [results, setResults] = useState<Record<string, T[]>>({})
  // A stable dependency for the effect: recomputed from the keys, so a new `load` closure does not refetch.
  const sourceKey = sources.map((source) => source.key).join("\n")
  const sourcesRef = useRef(sources)
  sourcesRef.current = sources
  useEffect(() => {
    const current = new AbortController()
    let cancelled = false
    void (async () => {
      // Typed searches wait for a pause before asking the server again.
      await pause(current.signal)

      if (cancelled || current.signal.aborted) return

      if (!query) {
        setResults({})

        return
      }

      const next = await Promise.all(
        sourcesRef.current.map((source) =>
          source
            .load(query, current.signal)
            .catch((): T[] => [])
            .then((items) => [source.key, items] as const),
        ),
      )

      if (cancelled || current.signal.aborted) return
      setResults(Object.fromEntries(next))
    })()

    return () => {
      cancelled = true
      current.abort()
    }
  }, [query, sourceKey])

  return results
}

function pause(signal: AbortSignal) {
  return new Promise<void>(resolve => {
    const timer = setTimeout(resolve, 120);
    signal.addEventListener("abort", () => {
      clearTimeout(timer);
      resolve();
    }, {
      once: true
    });
  });
}
