/** @jsxImportSource react */
import { createStore, replace, mutate, type Store } from "@aicraft/ui/state";
import { useMemo } from "react";
import { createRoot } from "@aicraft/ui/react";

import { createSimpleContext } from "@aicraft/ui/context";
import { useParams } from "react-router";
import { base64Encode } from "@aicraft/util/encode";
import { Persist, persisted } from "@/runtime/persistence/storage";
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
function createCommentSessionState(store: Store<CommentStore>, setStore: SetStoreFunction<CommentStore>) {
  const state = createStore<{
    focus: CommentFocus | null;
    active: CommentFocus | null;
  }>({
    focus: null,
    active: null
  });

  // Reuse the previous array when contents are unchanged so consumers keep a stable
  // identity; a fresh array per call cascaded into diff annotation re-renders.
  let lastAll: LineComment[] = [];
  const all = () => {
    const next = aggregate(store.comments);
    if (next.length === lastAll.length && next.every((item, index) => item === lastAll[index])) return lastAll;
    lastAll = next;
    return next;
  };
  const setRef = (key: "focus" | "active", value: CommentFocus | null | ((value: CommentFocus | null) => CommentFocus | null)) => setState(key, value);
  const setFocus = (value: CommentFocus | null | ((value: CommentFocus | null) => CommentFocus | null)) => setRef("focus", value);
  const setActive = (value: CommentFocus | null | ((value: CommentFocus | null) => CommentFocus | null)) => setRef("active", value);
  const list = (file: string) => store.comments[file] ?? [];
  const add = (input: Omit<LineComment, "id" | "time">) => {
    const next: LineComment = {
      id: uuid(),
      time: Date.now(),
      ...input,
      selection: cloneSelection(input.selection)
    };
    (() => {
      mutate(store, d => {
        d.comments = items => [...(items ?? []), next];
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
      mutate(store, d => {
        d.comments = items => (items ?? []).filter(item => item.id !== id);
      });
      setFocus(current => current?.file === file && current.id === id ? null : current);
    })();
  };
  const update = (file: string, id: string, comment: string) => {
    mutate(store, d => {
      d.comments = items => (items ?? []).map(item => {
        if (item.id !== id) return item;
        return {
          ...item,
          comment
        };
      });
    });
  };
  const replace = (comments: LineComment[]) => {
    ;
    (() => {
      mutate(store, d => {
        d.comments = reconcile(group(comments));
      });
      setFocus(null);
      setActive(null);
    })();
  };
  const clear = () => {
    ;
    (() => {
      mutate(store, d => {
        d.comments = reconcile({});
      });
      setFocus(null);
      setActive(null);
    })();
  };
  return {
    list,
    all,
    add,
    remove,
    update,
    replace,
    clear,
    focus: () => state.focus,
    setFocus,
    clearFocus: () => setRef("focus", null),
    active: () => state.active,
    setActive,
    clearActive: () => setRef("active", null)
  };
}
export function createCommentSessionForTest(comments: Record<string, LineComment[]> = {}) {
  const store = createStore<CommentStore>({
    comments
  });
  return createCommentSessionState(store, setStore);
}
function createCommentSession(scope: ServerScope, dir: string, id: string | undefined) {
  const [store, setStore, _, ready] = persisted(Persist.serverScoped(scope, dir, id, "comments"), CommentStore, {
    comments: {}
  });
  const session = createCommentSessionState(store, setStore);
  return {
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
    const cache = createScopedCache(key => {
      const decoded = decodeSessionKey(key);
      return createRoot(dispose => ({
        value: createCommentSession(serverSDK.scope, decoded.dir, decoded.id === WORKSPACE_KEY ? undefined : decoded.id),
        dispose
      }));
    }, {
      maxEntries: MAX_COMMENT_SESSIONS,
      dispose: entry => entry.dispose()
    });
    useEffect(() => {
      return () => cache.clear();
    }, []);
    const load = (dir: string, id: string | undefined) => {
      const key = sessionKey(dir, id);
      return cache.get(key).value;
    };
    const session = useMemo(() => load(base64Encode(sdk().directory), params.id), []);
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