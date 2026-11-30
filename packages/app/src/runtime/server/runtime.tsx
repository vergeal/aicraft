/** @jsxImportSource react */
import { createSimpleContext } from "@aicraft/ui/context";
import { useEffect } from "react";
import { Accessor } from "@aicraft/ui/react";
import { createStore } from "@aicraft/ui/state";
import { createServerProjects, ServerConnection, useServers } from "./registry";
import { createServerControllersState, selectServerCtx, selectServerSignedOut, serverCredentials, transitionServerControllers, type ServerControllersEvent, type ServerControllersState } from "./machine";
import { pathKey } from "@/workspaces/path-key";
import { useServerHealth } from "@/runtime/server/health";
import { selectServerHostname } from "@/runtime/server/health-machine";
import { createServerSdkContext } from "./client";
import { createServerSyncContext } from "./sync";
import { createData, createSessionRetention } from "@aicraft/client/solid";
import type { ServerScope } from "@/runtime/server/scope";
import { createPermissionAutoApprover } from "@/session/requests/auto-approve";
import { createServerNotificationState } from "@/shell/notifications/notification";
import { createNotificationCoordinator } from "@/shell/notifications/coordinator";
import { useCurrentRoute } from "@/shell/state/layout";
import { useTabs } from "@/shell/tabs/tabs";
import { Persist, persisted } from "@/runtime/persistence/storage";
import { createDesktopData } from "./data";
import { ModelState } from "./persistence";
import { useLanguage } from "@/runtime/i18n/language";
import { showToast } from "@/shell/notifications/toast";
import { formatServerError } from "./errors";
import { useSettings } from "@/settings/model";
import { timelinePreset } from "@aicraft/session-ui/timeline/detail";
import type { SessionInfo } from "@aicraft/client/promise";
import { projectForSession } from "@/shell/layout/helpers";
import { isProjectDirectory } from "@/workspaces/paths";
import type { Project } from "@/runtime/server/types";
export const {
  use: useGlobal,
  provider: GlobalProvider
} = createSimpleContext({
  name: "Global",
  init: () => {
    const server = useServers();
    const models = createGlobalModels();
    const notificationCoordinator = createNotificationCoordinator();
    // A controller is created from an event handler, not during render, so the contexts it
    // reads are resolved here once and passed in.
    const language = useLanguage();
    const settings = useSettings();
    const tabs = useTabs();
    const currentRoute = useCurrentRoute();

    // Every server's controller, created and disposed only by the machine's effects. Readers derive the live
    // controller from this state and never start one themselves. The state is external, so a
    // component that renders a controller subscribes to this store rather than reading a
    // snapshot; `serverCtx` below is the read that does not subscribe.
    const controllerStore = createStore<{ state: ServerControllersState<ServerCtx> }>({
      state: createServerControllersState<ServerCtx>(),
    });
    const dispatch = (event: ServerControllersEvent<ServerCtx>) => {
      const result = transitionServerControllers(controllerStore.getState().state, event);
      controllerStore.setState({ state: result.state });

      // A replaced controller is disposed before its successor starts, so the old one's cleanup cannot undo what the
      // new one registers under the same server key.
      result.effects.forEach(effect => {
        if (effect.type === "dispose") return effect.dispose();
        // A controller's lifetime is its own dispose: there is no owner tree to end it.
        let dispose: () => void = () => {};
        const ctx = createServerController({
          conn: effect.conn,
          scope: server.scope(effect.key),
          isLocal: () => server.local(effect.conn),
          projects: server.projects.forServer(effect.key),
          notificationCoordinator,
          language,
          settings,
          tabs,
          currentRoute,
        });
        dispose = ctx.dispose;
        dispatch({
          type: "controller.created",
          key: effect.key,
          attempt: effect.attempt,
          ctx,
          dispose
        });
      });
    };
    const serverHealth = useServerHealth(() => server.list, probe => dispatch({
      type: "health.reported",
      key: probe.key,
      auth: probe.auth,
      result: probe.result
    }));

    // Runs during updates, so listed servers have a controller before anything reads them, including on first render.
    // Reading the credentials here tracks the saved password and a plugin server's endpoint and state.
    useEffect(() => {
      const entries = server.list.map(conn => ({
        key: ServerConnection.key(conn),
        conn,
        credentials: serverCredentials(conn)
      }));
      (() => dispatch({
        type: "servers.synced",
        entries
      }))();
    }, []);
    useEffect(() => {
      return () => dispatch({
        type: "disposed"
      });
    }, []);
    useEffect(() => {
      for (const conn of server.list) {
        const key = ServerConnection.key(conn);
        const hostname = selectServerHostname(serverHealth.status[key]);
        if (hostname) server.setHostname(key, hostname);
      }
    }, []);
    return {
      servers: {
        list: () => server.list,
        health: serverHealth.status,
        retry: serverHealth.retry
      },
      models,
      /** Runs each keyed sound and system notification once across windows; notifications only while none has focus. */
      notifications: notificationCoordinator,
      /** The live controller of a server, or undefined while it is unlisted or rejects our credentials. Reactive. */
      serverCtx(key: ServerConnection.Key) {
        return selectServerCtx(controllerStore.getState().state, key);
      },
      /** The server rejects our credentials and waits for the user to sign in again. Reactive. */
      serverSignedOut(key: ServerConnection.Key) {
        return selectServerSignedOut(controllerStore.getState().state, key);
      }
    };
  }
});
function createGlobalModels() {
  const [store, setStore, _, ready] = persisted(Persist.global("model"), ModelState, {
    user: [],
    recent: [],
    favorite: [],
    variant: {}
  });

  return {
    store,
    set: setStore,
    ready,
    // Both lists read straight from the store. The provider gates on `ready`, so a reader
    // never sees the empty initial list as if it were the loaded one.
    recent: () => store.recent,
    favorite: () => store.favorite,
    // Marks models visible in the picker regardless of the "latest per family" default.
    show(models: ReadonlyArray<{
      providerID: string;
      modelID: string;
    }>) {
      const seen = new Map(store.user.map((item, index) => [`${item.providerID}:${item.modelID}`, index]));
      for (const model of models) {
        const index = seen.get(`${model.providerID}:${model.modelID}`);
        if (index !== undefined) {
          setStore("user", index, "visibility", "show");
          continue;
        }
        seen.set(`${model.providerID}:${model.modelID}`, store.user.length);
        setStore("user", store.user.length, {
          providerID: model.providerID,
          modelID: model.modelID,
          visibility: "show"
        });
      }
    }
  };
}
function createServerController(input: {
  conn: ServerConnection.Any;
  scope: ServerScope;
  isLocal: Accessor<boolean>;
  projects: ReturnType<typeof createServerProjects>;
  notificationCoordinator: ReturnType<typeof createNotificationCoordinator>;
  language: ReturnType<typeof useLanguage>;
  settings: ReturnType<typeof useSettings>;
  tabs: ReturnType<typeof useTabs>;
  currentRoute: ReturnType<typeof useCurrentRoute>;
}) {
  const { conn, scope, isLocal, projects, notificationCoordinator, language, settings, tabs, currentRoute } = input;
  const connKey = ServerConnection.key(conn);
  const sdk = createServerSdkContext(conn, scope);
  const source = createData({
    api: () => sdk.api,
    initialMessageLimit: () => timelinePreset(settings.general.timelineDetail)?.id === "compact" ? 40 : 20,
    event: {
      on: sdk.event.on,
      listen: handler => sdk.event.listen(event => handler({
        name: event.type,
        details: event
      }))
    },
    connection: sdk.connection,
    directory: "",
    // The timeline shows tool output as text only, so screenshots in tool results never need their bytes here.
    omitToolFileData: true,
    onError(error) {
      showToast({
        variant: "error",
        title: language.t("common.requestFailed"),
        description: formatServerError(error, language.t)
      });
    }
  });
  const data = createDesktopData({
    data: source,
    remove: sessionID => sdk.api.session.remove({
      sessionID
    })
  });

  // Transcripts otherwise stay loaded for every session this window ever opened. Open tabs and the three most
  // recently viewed sessions keep theirs; any other session reloads its transcript when it is opened again.
  createSessionRetention({
    session: data.session,
    current: () => (currentRoute.type === "session" && currentRoute.server === connKey ? currentRoute.sessionId : undefined),
    // Until the stored tabs load, keep every transcript so startup never evicts a tab's session.
    keep: () => (tabs.ready() ? tabs.store.flatMap(tab => tab.type === "session" && tab.server === connKey ? [tab.sessionId, ...(tab.routeSessionId ? [tab.routeSessionId] : [])] : []) : data.session.list().map(session => session.id)),
    limit: 3
  });
  const sync = createServerSyncContext(sdk, data);
  const autoApprove = createPermissionAutoApprover({
    sdk,
    data,
    permissions: settings.permissions
  });
  const notification = createServerNotificationState({
    sdk,
    data,
    key: connKey,
    coordinator: notificationCoordinator
  });

  // Projects whose repository has no root commit share the `global` ID; their name and icon stay local to the
  // directory because the server cannot tell them apart.
  function withLocalMeta(project: Project): Project {
    if (project.id !== "global") return project;
    return {
      ...project,
      ...sync.child(project.worktree)[0].projectMeta
    };
  }
  // Derived from the synced project list on every render; the sync store is the input.
  const list = sync.data.project.map(withLocalMeta);

  // One directory can belong to several project IDs, for example a folder resolved before `.git` existed and again
  // after a remote was added. The list is most recent first, so the first project per path is the current one.
  const unique = (() => {
    const seen = new Set<string>();
    return list.filter(project => {
      const key = pathKey(project.worktree);
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  })();

  // The projects this client has used, in server order. Using any ID of a path shows that path's current project.
  const used = (() => {
    const ids = new Set(projects.used());
    const paths = new Set(list.flatMap(project => (ids.has(project.id) ? [pathKey(project.worktree)] : [])));
    return unique.filter(project => paths.has(pathKey(project.worktree)));
  })();
  const forDirectory = (directory: string): Project | undefined => {
    const key = pathKey(directory);
    return list.find(project => pathKey(project.worktree) === key || project.sandboxes.some(sandbox => pathKey(sandbox) === key)) ?? list.filter(project => isProjectDirectory(project, directory)).toSorted((a, b) => b.worktree.length - a.worktree.length)[0];
  };

  // Older builds kept opened directories locally; once the server's list loads they become used project IDs.
  useEffect(() => {
    const legacy = projects.legacy();
    if (!legacy || !sync.project.ready()) return;
    (() => projects.migrate(legacy.flatMap(directory => forDirectory(directory)?.id ?? [])))();
  }, []);

  // Resolving a directory registers its project on the server; the list then reloads to include it, and the
  // project becomes this client's last used one.
  function add(directory: string) {
    return sdk.api.location.get({
      location: {
        directory
      }
    }).then(async location => {
      await sync.project.refresh();
      projects.touch(location.project.id);
      return list.find(project => project.id === location.project.id);
    }).catch(error => {
      showToast({
        variant: "error",
        title: language.t("common.requestFailed"),
        description: formatServerError(error, language.t)
      });
      return undefined;
    });
  }
  return {
    data,
    sdk,
    sync,
    get isLocal() {
      return isLocal();
    },
    projects: {
      list,
      unique,
      used,
      add,
      forDirectory,
      forSession: (session: SessionInfo): Project | undefined => projectForSession(session, list),
      last: () => list.find(project => project.id === projects.last()),
      // Marks the project of a directory as used from this client, and as the last one.
      touch(directory: string) {
        const id = forDirectory(directory)?.id;
        if (id) projects.touch(id);
      },
      // Removes a project from this client's used projects until it is used again; the server keeps it.
      hide(project: Pick<Project, "worktree">) {
        const key = pathKey(project.worktree);
        projects.hide(list.flatMap(item => pathKey(item.worktree) === key ? [item.id] : []));
      }
    },
    notification,
    autoApprove,
    /**
     * Releases everything this controller opened. The Global provider calls it when the
     * machine replaces the controller, before the successor starts.
     */
    dispose: () => {
      data.dispose();
    }
  };
}

/** The live controller of a server, or undefined while it is unlisted or rejects our credentials. Reactive. */
export function useServerCtx(server: Accessor<ServerConnection.Any | undefined>) {
  const global = useGlobal();
  return () => {
    const conn = server();
    return conn ? global.serverCtx(ServerConnection.key(conn)) : undefined;
  };
}
export type ServerCtx = ReturnType<typeof createServerController>;