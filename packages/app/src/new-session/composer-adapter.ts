/** @jsxImportSource react */
import { Predicate } from "effect";
import { base64Encode } from "@aicraft/util/encode";
import { Session } from "@aicraft/schema/session";
import { startTransition } from "react";
import { createStore } from "@aicraft/ui/state";
import type { ComposerSession, NewSessionComposerAdapter } from "@/composer/adapter";
import { useComposerState } from "@/composer/persistence";
import { createComposerControls, createComposerModelSelection } from "@/composer/selection";
import { createComposerProjectControls } from "./project/controller";
import { useLanguage } from "@/runtime/i18n/language";
import { useLocal } from "@/providers/models/selection";
import { useData, useServer } from "@/runtime/server/current";
import { useServerSDK } from "@/runtime/server/client";
import { useTabs } from "@/shell/tabs/tabs";
import { useWorkspaceLocation } from "@/workspaces/location";
import { createWorktree } from "@/workspaces/create";
import { showToast } from "@/shell/notifications/toast";
import { SessionRouteKey, SessionStateKey } from "@/runtime/server/scope";
import { createSessionMessageHandoff } from "@/session/handoff";
import type { DraftMcpControls } from "./mcp";
import { createNewSessionStartState, transitionNewSessionStart, viewNewSessionStart, type NewSessionStartEffect, type NewSessionStartEvent, type NewSessionStartState, type NewSessionStartTransition } from "./machine";

// Lives in the draft's tab memory, so an attempt outlives the draft screen that the pending tab replaces.
//
// No hooks here on purpose: this runs from `tabs.state(...)`, which only calls its factory when the tab has no entry
// yet. A `useState`/`useEffect` inside it would register two hooks on the first render and none afterwards, which
// moves every later hook in the caller's list. The store is the React form of the same state, and the screen
// subscribes to it.
export function createNewSessionStartStore() {
  const store = createStore<NewSessionStartState>(createNewSessionStartState());
  const runners = new Map<number, (effect: NewSessionStartEffect) => Promise<void>>();

  const run = (result: NewSessionStartTransition) => {
    result.effects.forEach(effect => void runners.get(effect.attempt)?.(effect));

    // Only one attempt is active at a time, and one that has settled runs no further effects.
    if (result.state.type !== "worktree" && result.state.type !== "mcp" && result.state.type !== "session") runners.clear();
  };

  const commit = (result: NewSessionStartTransition) => {
    store.setState(result.state, true);
    run(result);
  };

  return {
    store,
    // Read live so a handler always sees the current phase; the screen re-renders through its subscription.
    get view() {
      return viewNewSessionStart(store.getState());
    },
    dispatch(event: NewSessionStartEvent) {
      commit(transitionNewSessionStart(store.getState(), event));
    },
    dispose() {
      commit(transitionNewSessionStart(store.getState(), {
        type: "dispose"
      }));
    },
    // Opens the attempt's runner, which shows the pending tab, only when the machine accepts the start.
    start(event: Extract<NewSessionStartEvent, {
      type: "start";
    }>, open: (attempt: number) => (effect: NewSessionStartEffect) => Promise<void>) {
      const current = store.getState();
      const result = transitionNewSessionStart(current, event);

      if (result.state === current || result.state.type === "disposed") return false;
      runners.set(result.state.attempt, open(result.state.attempt));
      commit(result);

      return true;
    }
  };
}

export type NewSessionStartStore = ReturnType<typeof createNewSessionStartStore>;

type Started = Awaited<ReturnType<NewSessionComposerAdapter["start"]>>;

export function createNewSessionComposerAdapter(props: {
  draftID: string;
  worktree: () => string;
  branch: () => string | undefined;
  submitted: () => void;
  mcp: DraftMcpControls;
  start: NewSessionStartStore;
}) {
  const prompt = useComposerState();
  const state = prompt.capture();
  const local = useLocal();
  const data = useData();
  const server = useServer();
  const serverSDK = useServerSDK();
  const tabs = useTabs();
  const location = useWorkspaceLocation();
  const language = useLanguage();

  const model = createComposerModelSelection({
    agent: () => local.agent.current()
  });

  const controls = createComposerControls({
    model
  });

  const adapter: NewSessionComposerAdapter = {
    kind: "new-session",
    state,
    ready: prompt.ready,
    controls: () => controls,
    working: () => false,
    submitted: props.submitted,
    start(selection, submission, message) {
      const currentDirectory = location().directory;

      const projectDirectory = data.location.info({
        directory: currentDirectory
      })?.project.canonical ?? currentDirectory;

      const worktree = props.worktree();
      const directory = worktree === "main" ? projectDirectory : worktree;
      const sessionID = Session.ID.create();
      const settled = Promise.withResolvers<Started>();

      const accepted = props.start.start({
        type: "start",
        sessionID,
        workspace: worktree === "create" ? {
          type: "new",
          projectDirectory,
          branch: props.branch()
        } : {
          type: "existing",
          directory
        },
        mcp: props.mcp.capture(),
        toggling: worktree !== "create" && props.mcp.toggling(directory)
      }, attempt => {
        const pending = tabs.prepareSession(props.draftID, {
          server: server.key,
          sessionId: sessionID
        }, {
          message,
          selection,
          view: () => props.start.view
        });

        return async effect => {
          await pending.ready;

          if (effect.type === "worktree.create") {
            props.start.dispatch(await createWorktree({
              api: serverSDK.api,
              data,
              directory: effect.projectDirectory,
              project: data.location.info({
                directory: effect.projectDirectory
              })?.project,
              branch: effect.branch
            }).then(directory => ({
              type: "worktree.created",
              attempt,
              directory
            }) as const, error => ({
              type: "worktree.failed",
              attempt,
              message: errorMessage(language, error)
            }) as const));

            return;
          }

          if (effect.type === "mcp.prepare") {
            const prepared = await props.mcp.prepare(effect.directory, effect.mcp);
            props.start.dispatch({
              type: prepared ? "mcp.prepared" : "mcp.failed",
              attempt
            });

            return;
          }

          if (effect.type === "session.create") {
            props.start.dispatch(await data.session.create({
              id: effect.sessionID,
              agent: selection.agent,
              model: {
                id: selection.model.modelID,
                providerID: selection.model.providerID,
                variant: selection.variant
              },
              location: {
                directory: effect.directory
              }
            }).request.then(() => ({
              type: "session.created",
              attempt
            }) as const, error => ({
              type: "session.failed",
              attempt,
              message: errorMessage(language, error)
            }) as const));

            return;
          }

          if (effect.type === "session.promote") {
            // React applies a transition synchronously, so there is no boundary to await: `ready` settles at once.
            const cleanupReady = Promise.resolve(startTransition(() => {
              local.session.promote(effect.directory, effect.sessionID, {
                agent: selection.agent,
                model: selection.model,
                variant: selection.variant ?? null,
                choices: model.remembered()
              });
              submission.retarget(prompt.capture({
                dir: base64Encode(effect.directory),
                id: effect.sessionID
              }, {
                server: server.key,
                scope: serverSDK.scope
              }), {
                preserveDraft: true
              });
            }));

            settled.resolve({
              cleanupReady,
              complete: async () => {
                await pending.complete(submission.target());
              },
              session: createdSession(effect.sessionID, effect.directory)
            });

            return;
          }

          if (effect.type === "toast") {
            showToast({
              title: language.t(effect.title),
              description: effect.message
            });

            return;
          }

          if (effect.type === "tab.rollback") {
            if (effect.worktree) {
              data.project.invalidate();
              await data.project.sync().catch(() => undefined);
            }

            await pending.rollback(effect.worktree?.directory);

            if (effect.worktree) props.mcp.remember(effect.worktree.directory, effect.worktree.mcp);
          }

          settled.resolve(undefined);
        };
      });

      if (!accepted) {
        // A start is refused only while an earlier attempt is still live. Say so instead of dropping the send without
        // a request, a busy state or a message, which reads as a dead button.
        showToast({
          title: language.t("prompt.toast.promptSendFailed.title")
        });

        return Promise.resolve(undefined);
      }

      return settled.promise;
    }
  };

  const createdSession = (id: Session.ID, directory: string): ComposerSession => ({
    id,
    directory,
    handoff: createSessionMessageHandoff(SessionStateKey.from(serverSDK.scope, SessionRouteKey.fromRoute(base64Encode(directory), id)), id, serverSDK.event),
    api: serverSDK.api.session,
    data,
    current: () => data.session.get(id),
    admitted: messageID => data.session.input.has(id, messageID) || !!data.session.message.get(id, messageID)
  });

  return {
    adapter,
    project: createComposerProjectControls({
      draftId: props.draftID,
      worktree: props.worktree
    }),
    model,
    ready: prompt.ready
  };
}

function errorMessage(language: ReturnType<typeof useLanguage>, cause: unknown) {
  if (Predicate.hasProperty(cause, "message") && Predicate.isString(cause.message)) return cause.message;

  if (Predicate.hasProperty(cause, "data") && Predicate.hasProperty(cause.data, "message") && Predicate.isString(cause.data.message) && cause.data.message) return cause.data.message;

  return language.t("common.requestFailed");
}