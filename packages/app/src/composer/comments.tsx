/** @jsxImportSource react */
import { createStore, mutate, setValue, snapshot, type Store } from "@aicraft/ui/state";
import { useStore } from "@aicraft/ui/state/react";
import { useEffect, useRef } from "react";

import { createSimpleContext } from "@aicraft/ui/context";
import { useParams } from "react-router";
import { base64Encode } from "@aicraft/util/encode";
import { Persist, createPersisted } from "@/runtime/persistence/storage";
import { usePlatform, type Platform } from "@/runtime/platform/platform";
import { useServerSDK } from "@/runtime/server/client";
import type { ServerScope } from "@/runtime/server/scope";
import { createScopedCache } from "@/runtime/server/scoped-cache";
import { uuid } from "@aicraft/util/uuid";
import type { SelectedLineRange } from "@/workspaces/files/model";
import { useWorkspaceLocation } from "@/workspaces/location";
import { CommentStore, type LineComment } from "./schema";
export type { LineComment } from "./schema";
type CommentFocus = {
  file: string;
  id: string;
};
const WORKSPACE_KEY = "__workspace__";
const MAX_COMMENT_SESSIONS = 20;
function sessionKey(dir: string, id: string | undefined) {
  return `${dir}\n${id ?? WORKSPACE_KEY}`;
}
function decodeSessionKey(key: string) {
  const split = key.lastIndexOf("\n");
  if (split < 0) return {
    dir: key,
    id: WORKSPACE_KEY
  };
  return {
    dir: key.slice(0, split),
    id: key.slice(split + 1)
  };
}
function aggregate(comments: Record<string, LineComment[]>) {
  return Object.keys(comments).flatMap(file => comments[file] ?? []).slice().sort((a, b) => a.time - b.time);
}
function cloneSelection(selection: SelectedLineRange): SelectedLineRange {
  const next: SelectedLineRange = {
    start: selection.start,
    end: selection.end
  };
  if (selection.side) next.side = selection.side;
  if (selection.endSide) next.endSide = selection.endSide;
  return next;
}
function cloneComment(comment: LineComment): LineComment {
  return {
    ...comment,
    selection: cloneSelection(comment.selection)
  };
}
function group(comments: LineComment[]) {
  return comments.reduce<Record<string, LineComment[]>>((acc, comment) => {
    const list = acc[comment.file];
    const next = cloneComment(comment);
    if (list) {
      list.push(next);
      return acc;
    }
    acc[comment.file] = [next];
    return acc;
  }, {});
}
/** Who the comment UI has focused or selected; a plain holder so non-rendering callers can drive it too. */
type CommentSelection = {
  focus: CommentFocus | null
  active: CommentFocus | null
}

function createCommentSelection(initial: CommentSelection = { focus: null, active: null }) {
  return { ...initial }
}

function commentSessionState(
  store: Store<CommentStore>,
  readSelection: () => CommentSelection,
  writeSelection: (next: CommentSelection) => void,
) {

  // Reuse the previous array when contents are unchanged so consumers keep a stable
  // identity; a fresh array per call cascaded into diff annotation re-renders.
  let lastAll: LineComment[] = [];
  const all = () => {
    const next = aggregate(snapshot(store).comments);
    if (next.length === lastAll.length && next.every((item, index) => item === lastAll[index])) return lastAll;
    lastAll = next;
    return next;
  };
  const setRef = (
    key: "focus" | "active",
    value: CommentFocus | null | ((value: CommentFocus | null) => CommentFocus | null),
  ) => {
    const state = readSelection();
    writeSelection({ ...state, [key]: typeof value === "function" ? value(state[key]) : value });
  };
  const setFocus = (value: CommentFocus | null | ((value: CommentFocus | null) => CommentFocus | null)) => setRef("focus", value);
  const setActive = (value: CommentFocus | null | ((value: CommentFocus | null) => CommentFocus | null)) => setRef("active", value);
  const list = (file: string) => snapshot(store).comments[file] ?? [];
  const add = (input: Omit<LineComment, "id" | "time">) => {
    const next: LineComment = {
      id: uuid(),
      time: Date.now(),
      ...input,
      selection: cloneSelection(input.selection)
    };
    (() => {
      mutate(store, (d) => {
        const file = d.comments[next.file] ?? []
        d.comments[next.file] = [...file, next]
      });
      setFocus({
        file: input.file,
        id: next.id
      });
    })();
    return next;
  };
  const remove = (file: string, id: string) => {
    ;
    (() => {
      mutate(store, (d) => {
        d.comments[file] = (d.comments[file] ?? []).filter((item) => item.id !== id)
      });
      setFocus(current => current?.file === file && current.id === id ? null : current);
    })();
  };
  const update = (file: string, id: string, comment: string) => {
    mutate(store, (d) => {
      d.comments[file] = (d.comments[file] ?? []).map((item) =>
        item.id === id ? { ...item, comment } : item,
      )
    });
  };
  const replace = (comments: LineComment[]) => {
    ;
    (() => {
      mutate(store, (d) => {
        d.comments = group(comments)
      });
      setFocus(null);
      setActive(null);
    })();
  };
  const clear = () => {
    ;
    (() => {
      mutate(store, (d) => {
        d.comments = {}
      });
      setFocus(null);
      setActive(null);
    })();
  };
  return {
    store,
    list,
    all,
    add,
    remove,
    update,
    replace,
    clear,
    focus: () => readSelection().focus,
    setFocus,
    clearFocus: () => setRef("focus", null),
    active: () => readSelection().active,
    setActive,
    clearActive: () => setRef("active", null)
  };
}
export function createCommentSessionForTest(comments: Record<string, LineComment[]> = {}) {
  const store = createStore<CommentStore>({
    comments,
  });
  // Tests drive the session directly; the UI's selection holder is plain state here.
  const selection = createCommentSelection()
  return commentSessionState(store, () => selection, (next) => Object.assign(selection, next))
}

/**
 * One comment session per directory and session id.
 *
 * The store is owned by `persisted`, not by React: the provider that serves it keeps a bounded cache of sessions, and
 * each session holds its own focus and active selections. Nothing here is a hook, because `createScopedCache` builds
 * an entry on a miss — a component body runs each of its hooks on every render, so a session created lazily inside the
 * cache could not hold any.
 */
type CommentSession = ReturnType<typeof createCommentSession>

function createCommentSession(
  platform: Platform,
  scope: ServerScope,
  dir: string,
  id: string | undefined,
) {
  const [store, , _, ready] = createPersisted(Persist.serverScoped(scope, dir, id, "comments"), CommentStore, {
    comments: {},
  }, platform);
  // Read and written by the provider, which subscribes to it; the plain store keeps it outside any hook order.
  const selection = createStore<CommentSelection>(createCommentSelection());
  const session = commentSessionState(
    store,
    () => snapshot(selection),
    (next) => setValue(selection, next),
  );
  return {
    selection,
    ready,
    list: session.list,
    all: session.all,
    add: session.add,
    remove: session.remove,
    update: session.update,
    replace: session.replace,
    clear: session.clear,
    focus: session.focus,
    setFocus: session.setFocus,
    clearFocus: session.clearFocus,
    active: session.active,
    setActive: session.setActive,
    clearActive: session.clearActive
  };
}
export const {
  use: useComments,
  provider: CommentsProvider
} = createSimpleContext({
  name: "Comments",
  gate: false,
  init: () => {
    const params = useParams();
    const sdk = useWorkspaceLocation();
    const serverSDK = useServerSDK();
    const platform = usePlatform();
    // The session objects are owned by this provider and live as long as it does; the cache only bounds how many
    // directories are remembered. It is created once: rebuilding it on a render dropped every comment session and
    // left pending writes pointed at an orphaned cache.
    const cacheRef = useRef<ReturnType<typeof createScopedCache<{ value: CommentSession }>> | undefined>(undefined);
    if (!cacheRef.current) {
      cacheRef.current = createScopedCache(
        (key) => {
          const decoded = decodeSessionKey(key);
          return {
            value: createCommentSession(
              platform,
              serverSDK.scope,
              decoded.dir,
              decoded.id === WORKSPACE_KEY ? undefined : decoded.id,
            ),
          };
        },
        {
          maxEntries: MAX_COMMENT_SESSIONS,
        },
      );
    }
    const cache = cacheRef.current;
    useEffect(() => {
      return () => cache.clear();
    }, [cache]);
    const session = cache.get(sessionKey(base64Encode(sdk().directory), params.id)).value;
    // Subscribing re-renders this provider when the routed session's selection moves, which is what makes
    // `focus()` and `active()` current for the consumers below.
    useStore(session.selection, (state) => state);
    return {
      ready: () => session.ready(),
      list: (file: string) => session.list(file),
      all: () => session.all(),
      add: (input: Omit<LineComment, "id" | "time">) => session.add(input),
      remove: (file: string, id: string) => session.remove(file, id),
      update: (file: string, id: string, comment: string) => session.update(file, id, comment),
      replace: (comments: LineComment[]) => session.replace(comments),
      clear: () => session.clear(),
      focus: () => session.focus(),
      setFocus: (focus: CommentFocus | null) => session.setFocus(focus),
      clearFocus: () => session.clearFocus(),
      active: () => session.active(),
      setActive: (active: CommentFocus | null) => session.setActive(active),
      clearActive: () => session.clearActive()
    };
  }
});