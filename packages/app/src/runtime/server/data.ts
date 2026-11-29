/** @jsxImportSource react */
import type { Data } from "@aicraft/client/solid";
import { isSessionNotFoundError, type AicraftEvent, type SessionInfo } from "@aicraft/client/promise";
import { createStore, mutate } from "@aicraft/ui/state";
import { createSetStore } from "@/runtime/persistence/set-store";
import { uuid } from "@aicraft/util/uuid";
type SessionMutation = {
  readonly id: string;
  readonly type: "remove";
  readonly sessionID: string;
};
const REMOVED_SESSION_LIMIT = 512;

// The events on which the server advances a session's `time.updated` to the event's time.
const SESSION_ACTIVITY = ["session.inbox.enqueued", "session.step.started", "session.step.ended", "session.step.failed", "session.renamed", "session.agent.selected", "session.model.selected", "session.metadata.updated", "session.permissions", "session.moved", "session.archived", "session.unarchived", "session.revert.staged", "session.revert.cleared", "session.revert.committed"] satisfies AicraftEvent["type"][];
export function createDesktopData(input: {
  data: Data;
  remove: (sessionID: string) => Promise<void>;
}) {
  const mutation = createSessionMutations(input.remove);
  const activityStore = createStore<Record<string, number | undefined>>({});
  const setActivity = createSetStore(activityStore);

  // Every subscription this factory opens is handed back in `dispose`, which the controller
  // that owns it runs when the server goes away.
  const unsubscribes: (() => void)[] = []
  unsubscribes.push(
    input.data.on("session.deleted", (event) => {
      setActivity(event.data.sessionID, undefined);
      mutation.deleted(event.data.sessionID);
    }),
  );

  // Lists loaded earlier (the Home index, the live store, search results) learn each session's newer
  // `time.updated` from its events, so they rank sessions in the server's order without reloading.
  for (const type of SESSION_ACTIVITY)
    unsubscribes.push(
      input.data.on(type, (event) => {
        const current = activityStore.getState()[event.data.sessionID] ?? 0;
        if (event.created > current) setActivity(event.data.sessionID, event.created);
      }),
    );
  const apply = (sessions: readonly SessionInfo[], options?: {
    activity?: boolean;
  }) => mutation.apply(sessions).map(session => {
    if (options?.activity === false) return session;
    const updated = activityStore.getState()[session.id];
    return updated && updated > session.time.updated ? {
      ...session,
      time: {
        ...session.time,
        updated
      }
    } : session;
  });
  return {
    ...input.data,
    dispose: () => {
      unsubscribes.forEach((stop) => stop());
      input.data.dispose();
    },
    session: {
      ...input.data.session,
      list: () => apply(input.data.session.list()),
      apply,
      remove: (sessionID: string) => mutation.remove(sessionID).then(() => {
        setActivity(sessionID, undefined);
        input.data.session.forget(sessionID);
      })
    }
  };
}
export function createSessionMutations(remove: (sessionID: string) => Promise<void>) {
  const store = createStore<{
    session: SessionMutation[];
  }>({
    session: []
  });
  const clear = (id: string) => {
    mutate(store, (d) => {
      d.session = d.session.filter((mutation) => mutation.id !== id);
    });
  };
  const append = (current: readonly SessionMutation[], next: SessionMutation) => [...current.filter(mutation => mutation.sessionID !== next.sessionID), next].slice(-REMOVED_SESSION_LIMIT);
  return {
    apply(sessions: readonly SessionInfo[]) {
      const removed = new Set(store.getState().session.flatMap(mutation => mutation.type === "remove" ? [mutation.sessionID] : []));
      return removed.size === 0 ? [...sessions] : sessions.filter(session => !removed.has(session.id));
    },
    remove(sessionID: string) {
      const mutation = {
        id: uuid(),
        type: "remove" as const,
        sessionID
      };
      mutate(store, (d) => {
        d.session = append(d.session, mutation);
      });
      return Promise.resolve().then(() => remove(sessionID)).catch(error => {
        if (isSessionNotFoundError(error)) return;
        clear(mutation.id);
        throw error;
      });
    },
    // Keep the deleted session hidden: cached lists such as the Home index still hold it until they refetch.
    deleted(sessionID: string) {
      mutate(store, (d) => {
        d.session = append(d.session, {
          id: uuid(),
          type: "remove",
          sessionID
        });
      });
    }
  };
}