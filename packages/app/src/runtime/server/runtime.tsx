/** @jsxImportSource react */
import { Fragment, createContext, createElement, useContext, useEffect, useRef } from "react";
import { Accessor, ParentProps } from "@aicraft/ui/react";
import { createStore, mutate } from "@aicraft/ui/state";
import { useStore } from "@aicraft/ui/state/react";
import { createServerProjects, ServerConnection, useServers } from "./registry";
import { createServerControllersState, selectServerSignedOut, serverCredentials, transitionServerControllers, type ServerControllersEvent, type ServerControllersState } from "./machine";
import { pathKey } from "@/workspaces/path-key";
import { useServerHealth } from "@/runtime/server/health";
import { selectServerHostname } from "@/runtime/server/health-machine";
import { createServerSdkContext } from "./client";
import { useServerSync } from "./sync";
import { createData, createSessionRetention } from "@aicraft/client/solid";
import type { ServerScope } from "@/runtime/server/scope";
import { createPermissionAutoApprover } from "@/session/requests/auto-approve";
import { useServerNotificationState } from "@/shell/notifications/notification";
import { createNotificationCoordinator } from "@/shell/notifications/coordinator";
import { useCurrentRoute } from "@/shell/state/layout";
import { useTabs } from "@/shell/tabs/tabs";
import { Persist, usePersisted } from "@/runtime/persistence/storage";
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
import { usePlatform } from "@/runtime/platform/platform";

export type ServerCtx = ReturnType<typeof useServerController>;

type GlobalValue = ReturnType<typeof useGlobalValue>;

const GlobalContext = createContext<GlobalValue | undefined>(undefined);

export const useGlobal = () => {
  const value = useContext(GlobalContext);
  if (!value) throw new Error("Global context must be used within a GlobalProvider");
  return value;
};

/**
 * The Global provider, which also owns the controller hosts.
 *
 * The machine decides which servers may have a controller; creating one runs hooks, so each eligible server gets a
 * `ServerControllerHost` rendered here. The hosts publish their controller while they render and the effect below
 * reports them to the machine once committed, which keeps reporting independent of parent/child effect order.
 */
export function GlobalProvider(props: ParentProps) {
  const value = useGlobalValue();
  return (
    <GlobalContext.Provider value={value}>
      <ServerControllers global={value} />
      {props.children}
    </GlobalContext.Provider>
  );
}

function useGlobalValue() {
  const server = useServers();
  const models = useGlobalModels();
  const notificationCoordinator = useNotificationCoordinator();
  const platform = usePlatform();
  const registry = useControllerRegistry();

  const controllerStore = useRef<ReturnType<typeof createStore<{ state: ServerControllersState<ServerCtx> }>> | undefined>(undefined);
  if (!controllerStore.current) {
    controllerStore.current = createStore<{ state: ServerControllersState<ServerCtx> }>({
      state: createServerControllersState<ServerCtx>()
    });
  }
  const stores = controllerStore.current;
  // Subscribing here means every availability change re-renders the provider, so a reader of `serverCtx` sees a
  // controller that appeared later without having to watch the machine itself.
  const state = useStore(stores, (current) => current.state);

  /*
   * A controller's synced data lives in its own store, which the provider does not watch: a project that arrives after
   * the controller started would never reach `ctx.projects`. Each host bumps its revision when that data changes, and
   * this subscription turns the bump into a render of the provider — and so of everything reading `serverCtx`.
   */
  const revisionsStore = useRef<ReturnType<typeof createStore<{ byKey: Record<string, number> }>> | undefined>(undefined);
  if (!revisionsStore.current) revisionsStore.current = createStore({ byKey: {} });
  const revisions = revisionsStore.current;
  useStore(revisions, (current) => current.byKey);

  const dispatch = (event: ServerControllersEvent<ServerCtx>) => {
    const result = transitionServerControllers(stores.getState().state, event);
    stores.setState({ state: result.state });

    // Disposal only. A created controller is reported by the effect below, from what its host published.
    result.effects.forEach((effect) => {
      if (effect.type === "dispose") effect.dispose();
    });
  };

  const serverHealth = useServerHealth(() => server.list, (probe) => dispatch({
    type: "health.reported",
    key: probe.key,
    auth: probe.auth,
    result: probe.result
  }));

  // The listed credentials of every server. The machine starts a controller when they appear and replaces it when an
  // HTTP server's credentials change.
  const entries = server.list.map((conn) => ({
    key: ServerConnection.key(conn),
    conn,
    credentials: serverCredentials(conn)
  }));
  const signature = entries.map((entry) => `${entry.key}\0${entry.credentials.controller}\0${entry.credentials.auth ?? ""}`).join("\n");
  const synced = useRef<string | undefined>(undefined);
  useEffect(() => {
    if (synced.current === signature) return;
    synced.current = signature;
    dispatch({
      type: "servers.synced",
      entries
    });
  }, [signature]);

  // A host published a controller for an attempt the machine is still starting: adopt it.
  useEffect(() => {
    for (const [key, slot] of stores.getState().state) {
      if (slot.type !== "starting") continue;
      const ctx = registry.get(key, slot.attempt);
      if (!ctx) continue;
      dispatch({
        type: "controller.created",
        key,
        attempt: slot.attempt,
        ctx,
        dispose: () => registry.release(key, ctx)
      });
    }
  });

  useEffect(() => {
    for (const conn of server.list) {
      const key = ServerConnection.key(conn);
      const hostname = selectServerHostname(serverHealth.status[key]);
      if (hostname) server.setHostname(key, hostname);
    }
  }, [server.list]);

  // A removed server takes its controller's resources with it.
  useEffect(() => () => registry.clear(), []);

  /*
   * One host per server the machine lets have a controller. A server the machine has not seen yet counts as absent, so
   * its host waits for `servers.synced` instead of flashing a second attempt at mount; only `starting` and `live` get
   * one, and the attempt is the slot's own, so the key stays stable between the two.
   */
  const hosts = server.list.flatMap((conn) => {
    const key = ServerConnection.key(conn);
    const slot = state.get(key);
    if (slot?.type !== "starting" && slot?.type !== "live") return [];
    return [{
      key,
      conn,
      attempt: slot.attempt,
      scope: server.scope(key),
      projects: server.projects.forServer(key)
    }];
  });

  return {
    servers: {
      list: () => server.list,
      // The subscribed record, not the live view: a reader renders again when an answer lands.
      health: serverHealth.health,
      retry: serverHealth.retry
    },
    models,
    /** Runs each keyed sound and system notification once across windows; notifications only while none has focus. */
    notifications: notificationCoordinator,
    /** The live controller of a server, or undefined while it is unlisted or rejects our credentials. */
    serverCtx(key: ServerConnection.Key) {
      return registry.get(key, state.get(key)?.attempt);
    },
    /** The server rejects our credentials and waits for the user to sign in again. */
    serverSignedOut(key: ServerConnection.Key) {
      return selectServerSignedOut(state, key);
    },
    hosts,
    registry,
    isLocal: (conn: ServerConnection.Any) => server.local(conn),
    /** A host calls this when its controller's synced data changes, so readers of `serverCtx` re-render. */
    bump(key: ServerConnection.Key) {
      mutate(revisions, (draft) => {
        draft.byKey[key] = (draft.byKey[key] ?? 0) + 1;
      });
    },
    platform
  };
}

/**
 * The controller each server's host published, keyed by the attempt it was created at.
 *
 * A read is not a subscription: `GlobalProvider` subscribes to the machine and re-renders when a controller becomes
 * available, which is what makes a later `serverCtx(key)` read visible to the tree.
 */
function useControllerRegistry() {
  // One ref holds both the map and the facade over it: the facade closes over the map for the owner's lifetime, so it
  // never needs a memo (and a memo here only added a hook to count).
  const owned = useRef<ControllerRegistry | undefined>(undefined);
  if (!owned.current) {
    const map = new Map<ServerConnection.Key, { attempt: number; ctx: ServerCtx }>();
    owned.current = {
      get(key, attempt) {
        const entry = map.get(key);
        if (!entry || attempt === undefined) return undefined;
        return entry.attempt === attempt ? entry.ctx : undefined;
      },
      publish(key, attempt, ctx) {
        map.set(key, { attempt, ctx });
      },
      release(key, ctx) {
        if (map.get(key)?.ctx === ctx) map.delete(key);
      },
      clear() {
        map.clear();
      }
    };
  }
  return owned.current;
}

type ControllerRegistry = {
  get(key: ServerConnection.Key, attempt: number | undefined): ServerCtx | undefined;
  publish(key: ServerConnection.Key, attempt: number, ctx: ServerCtx): void;
  release(key: ServerConnection.Key, ctx: ServerCtx): void;
  clear(): void;
};

function useNotificationCoordinator() {
  const owned = useRef<ReturnType<typeof createNotificationCoordinator> | undefined>(undefined);
  if (!owned.current) owned.current = createNotificationCoordinator();
  const coordinator = owned.current;
  // The coordinator's listeners belong to the owner's lifetime; the factory itself may not call a hook, so the cleanup
  // lives here instead.
  useEffect(() => () => coordinator.dispose(), [coordinator]);
  return coordinator;
}

/** The controller hosts of every eligible server, rendered above everything that reads `serverCtx`. */
export function ServerControllers(props: { global: ReturnType<typeof useGlobalValue> }) {
  return createElement(
    Fragment,
    null,
    ...props.global.hosts.map((host) => createElement(ServerControllerHost, {
      key: `${host.key}:${host.attempt}`,
      conn: host.conn,
      serverKey: host.key,
      attempt: host.attempt,
      scope: host.scope,
      projects: host.projects,
      global: props.global,
    } as Parameters<typeof ServerControllerHost>[0])),
  );
}

function ServerControllerHost(props: {
  conn: ServerConnection.Any;
  serverKey: ServerConnection.Key;
  attempt: number;
  scope: ServerScope;
  projects: ReturnType<typeof createServerProjects>;
  global: ReturnType<typeof useGlobalValue>;
}) {
  const ctx = useServerController({
    conn: props.conn,
    scope: props.scope,
    projects: props.projects,
    coordinator: props.global.notifications,
    isLocal: () => props.global.isLocal(props.conn)
  });
  // Published during render so a reader of `serverCtx` in this commit already finds it.
  props.global.registry.publish(props.serverKey, props.attempt, ctx);

  /*
   * The project list, the config and the path are pulled out of the synced store during this render. The provider does
   * not watch that store, so after a change the published controller would keep handing out the old snapshot: this
   * effect turns each change into a provider render through the revision counter.
   */
  const project = useStore(ctx.sync.state, (current) => current.project);
  const path = useStore(ctx.sync.state, (current) => current.path);
  const config = useStore(ctx.sync.state, (current) => current.config);
  useEffect(() => {
    props.global.bump(props.serverKey);
  }, [project, path, config, props.serverKey]);
  return null;
}

function useGlobalModels() {
  const [store, setStore, _, ready] = usePersisted(Persist.global("model"), ModelState, {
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

/**
 * One server's controller.
 *
 * The controller bundles the HTTP client, the data store, the synced projects and the notification state. Part of it
 * is a plain resource and part is hook-shaped, so it is a hook called during the render of `ServerControllerHost`.
 * What must outlive a render lives in `useRef`; the SDK is created once and then follows the listed connection.
 */
function useServerController(input: {
  conn: ServerConnection.Any;
  scope: ServerScope;
  projects: ReturnType<typeof createServerProjects>;
  coordinator: ReturnType<typeof createNotificationCoordinator>;
  isLocal: Accessor<boolean>;
}) {
  const platform = usePlatform();
  const language = useLanguage();
  const settings = useSettings();
  const tabs = useTabs();
  const currentRoute = useCurrentRoute();
  const connKey = ServerConnection.key(input.conn);

  const sdkRef = useRef<ReturnType<typeof createServerSdkContext> | undefined>(undefined);
  if (!sdkRef.current) sdkRef.current = createServerSdkContext(input.conn, input.scope, platform);
  const sdk = sdkRef.current;
  sdk.update(input.conn);

  const sdkDisposers = useDisposersRef();
  const dataRef = useRef<ReturnType<typeof createDesktopData> | undefined>(undefined);
  if (!dataRef.current) {
    const source = createData({
      api: () => sdk.api,
      initialMessageLimit: () => (timelinePreset(settings.general.timelineDetail)?.id === "compact" ? 40 : 20),
      event: {
        on: sdk.event.on,
        listen: (handler) =>
          sdk.event.listen((event) =>
            handler({
              name: event.type,
              details: event
            })
          )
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
    dataRef.current = createDesktopData({
      data: source,
      remove: (sessionID) =>
        sdk.api.session.remove({
          sessionID
        })
    });
    // Released when this host unmounts, which is what a replaced or unlisted server does.
    const owned = dataRef.current;
    sdkDisposers.current.push(() => {
      owned.dispose();
      sdk.dispose();
    });
  }
  const data = dataRef.current;

  // Transcripts otherwise stay loaded for every session this window ever opened. Open tabs and the three most
  // recently viewed sessions keep theirs; any other session reloads its transcript when it is opened again.
  //
  // Both reads go through `liveRetention`: the retention is created once, and the route and the tab list it asks about
  // change afterwards, so a captured first render would pin it to the session the window started on.
  const liveRetention = useRef({ currentRoute, tabs, data });
  liveRetention.current = { currentRoute, tabs, data };
  const retention = useRef<ReturnType<typeof createSessionRetention> | undefined>(undefined);
  if (!retention.current) {
    retention.current = createSessionRetention({
      session: data.session,
      current: () => {
        const live = liveRetention.current.currentRoute;
        return live.type === "session" && live.server === connKey ? live.sessionId : undefined;
      },
      // Until the stored tabs load, keep every transcript so startup never evicts a tab's session.
      keep: () => {
        const live = liveRetention.current;
        return live.tabs.ready()
          ? live.tabs.store.flatMap((tab) => (tab.type === "session" && tab.server === connKey ? [tab.sessionId, ...(tab.routeSessionId ? [tab.routeSessionId] : [])] : []))
          : live.data.session.list().map((session) => session.id);
      },
      limit: 3
    });
  }
  const sync = useServerSync(sdk, data);
  // The synced projects live in a store, so the host subscribes to it: the derived list below, and every reader of
  // `serverCtx(key)`, need a render when a project, its path or the config changes.
  useStore(sync.state, (current) => current.project);
  useStore(sync.state, (current) => current.path);
  useStore(sync.state, (current) => current.config);

  // The approver is created once, so it follows the settings through this stable object instead of capturing the
  // first render's copy: turning auto-approve on in Settings has to reach a server that is already running.
  const livePermissions = useRef(settings.permissions);
  livePermissions.current = settings.permissions;
  const autoApprove = useRef<ReturnType<typeof createPermissionAutoApprover> | undefined>(undefined);
  if (!autoApprove.current) {
    autoApprove.current = createPermissionAutoApprover({
      sdk,
      data,
      permissions: {
        autoApproves(project: Parameters<typeof settings.permissions.autoApproves>[0]) {
          return livePermissions.current.autoApproves(project);
        },
        autoApprovesOnServer(scope: Parameters<typeof settings.permissions.autoApprovesOnServer>[0]) {
          return livePermissions.current.autoApprovesOnServer(scope);
        },
      },
    });
  }
  const notification = useServerNotificationState({
    sdk,
    data,
    key: connKey,
    coordinator: input.coordinator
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
    return list.filter((project) => {
      const key = pathKey(project.worktree);
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  })();

  // The projects this client has used, in server order. Using any ID of a path shows that path's current project.
  const used = (() => {
    const ids = new Set(input.projects.used());
    const paths = new Set(list.flatMap((project) => (ids.has(project.id) ? [pathKey(project.worktree)] : [])));
    return unique.filter((project) => paths.has(pathKey(project.worktree)));
  })();
  const forDirectory = (directory: string): Project | undefined => {
    const key = pathKey(directory);
    return (
      list.find((project) => pathKey(project.worktree) === key || project.sandboxes.some((sandbox) => pathKey(sandbox) === key)) ??
      list.filter((project) => isProjectDirectory(project, directory)).toSorted((a, b) => b.worktree.length - a.worktree.length)[0]
    );
  };

  // Older builds kept opened directories locally; once the server's list loads they become used project IDs.
  const migrated = useRef(false);
  useEffect(() => {
    if (migrated.current) return;
    const legacy = input.projects.legacy();
    if (!legacy || !sync.project.ready()) return;
    migrated.current = true;
    input.projects.migrate(legacy.flatMap((directory) => forDirectory(directory)?.id ?? []));
  });

  // Resolving a directory registers its project on the server; the list then reloads to include it, and the
  // project becomes this client's last used one.
  function add(directory: string) {
    return sdk.api.location
      .get({
        location: {
          directory
        }
      })
      .then(async (location) => {
        await sync.project.refresh();
        input.projects.touch(location.project.id);
        return list.find((project) => project.id === location.project.id);
      })
      .catch((error) => {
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
      return input.isLocal();
    },
    projects: {
      list,
      unique,
      used,
      add,
      forDirectory,
      forSession: (session: SessionInfo): Project | undefined => projectForSession(session, list),
      last: () => list.find((project) => project.id === input.projects.last()),
      // Marks the project of a directory as used from this client, and as the last one.
      touch(directory: string) {
        const id = forDirectory(directory)?.id;
        if (id) input.projects.touch(id);
      },
      // Removes a project from this client's used projects until it is used again; the server keeps it.
      hide(project: Pick<Project, "worktree">) {
        const key = pathKey(project.worktree);
        input.projects.hide(list.flatMap((item) => (pathKey(item.worktree) === key ? [item.id] : [])));
      }
    },
    notification,
    autoApprove: autoApprove.current,
    /** Releases everything this controller opened. The host's unmount calls it when the controller is replaced. */
    dispose: () => sdkDisposers.current.forEach((dispose) => dispose())
  };
}

function useDisposersRef() {
  const owned = useRef<VoidFunction[]>([]);
  useEffect(() => () => {
    owned.current.forEach((dispose) => dispose());
    owned.current = [];
  }, []);
  return owned;
}

/** The live controller of a server, or undefined while it is unlisted or rejects our credentials. */
export function useServerCtx(server: Accessor<ServerConnection.Any | undefined>) {
  const global = useGlobal();
  return () => {
    const conn = server();
    return conn ? global.serverCtx(ServerConnection.key(conn)) : undefined;
  };
}
