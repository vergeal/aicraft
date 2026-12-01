/** @jsxImportSource react */
import { useEffect, useMemo, useRef, useState } from "react";
import { createListState, transitionList, type ListEvent, type ListGroup, type ListState } from "./list-machine";

export { groupItems } from "./list-machine";

export interface FilteredListProps<T> {
  items: T[] | ((filter: string) => T[] | Promise<T[]>);
  key: (item: T) => string;
  filterKeys?: string[];
  current?: T;
  groupBy?: (x: T) => string;
  sortBy?: (a: T, b: T) => number;
  sortGroupsBy?: (a: ListGroup<T>, b: ListGroup<T>) => number;
  skipFilter?: (item: T) => boolean;
  /** Groups that appear only when the query matched nothing else. See `ListConfig.fallbackGroups`. */
  fallbackGroups?: readonly string[];
  onSelect?: (value: T | undefined, index: number) => void;
  /** Makes the query parent-owned: the list shows this value and reports edits through `onFilter`. */
  filter?: string;
  onFilter?: (value: string) => void;
}

export function useFilteredList<T>(props: FilteredListProps<T>) {
  const [state, setState] = useState(createListState<T>(props.filter));
  // Handlers run after the render that created them, so they must transition the state the last dispatch produced.
  // Reading the render's snapshot dropped a synchronous load's own `load.resolved`: it carries the attempt the
  // transition just made, so the stale state rejected it and the list kept loading with the rows it had before.
  const current = useRef(state);
  current.current = state;
  // One controller for the hook's lifetime: a fresh one per render would never be the one that was aborted on unmount,
  // so a slow load could still settle into an unmounted hook.
  const lifetime = useRef<AbortController>(undefined);
  lifetime.current ??= new AbortController();
  useEffect(() => {
    const controller = lifetime.current;

    return () => controller?.abort();
  }, []);

  const commit = (next: ListState<T>) => {
    current.current = next;
    setState(next);
  };

  const dispatch = (event: ListEvent<T>, keyboard?: KeyboardEvent) => {
    const previous = current.current;
    const result = transitionList(previous, event, props);

    if (result.handled) keyboard?.preventDefault()
    commit(result.state);
    result.effects.forEach(effect => {
      if (effect.type === "load") load(effect.attempt, effect.query, previous);
    });
    result.effects.forEach(effect => {
      if (effect.type === "notify.filter") props.onFilter?.(effect.value);

      if (effect.type === "select") props.onSelect?.(effect.item, effect.index);
    });
  };

  const load = (attempt: number, query: string, previous: ListState<T>) => {
    // oxlint-disable-next-line anti-slop/no-runtime-typeof -- `items` is either a list or a loader for one
    const items = typeof props.items === "function" ? props.items(query) : props.items;

    if (!Array.isArray(items)) {
      void items.then(items => {
        if (!lifetime.current?.signal.aborted) dispatch({
          type: "load.resolved",
          attempt,
          items: items ?? []
        });
      }, () => {
        if (!lifetime.current?.signal.aborted) dispatch({
          type: "load.failed",
          attempt
        });
      });

      return;
    }

    // A synchronous load settles inside the batch, so readers never see its `loading` step.
    const resolved = transitionList(current.current, {
      type: "load.resolved",
      attempt,
      items
    }, props);

    // Callers often hand over a fresh array each render. Reloading identical rows must keep the previous state, or
    // `items.reload` would set state again on every render and never settle.
    commit(sameRows(resolved.state, previous) ? previous : resolved.state);
  };

  useEffect(() => {
    const value = props.filter;
    dispatch(value === undefined ? {
      type: "filter.uncontrolled"
    } : {
      type: "filter.controlled",
      value
    });
  }, [props.filter]);
  // Reload when the caller hands over a new list or loader. Dispatching during render would be a state update in the
  // render phase on every pass, which React runs again and again.
  useEffect(() => {
    dispatch({
      type: "items.reload"
    });
  }, [props.items]);
  const groups = useMemo(() => state.groups, [state]);
  const loading = useMemo(() => state.status === "loading", [state]);

  return {
    state,
    dispatch,
    grouped: {
      get latest() {
        return groups;
      },
      get loading() {
        return loading;
      },
      get state(): "ready" | "refreshing" {
        return loading ? "refreshing" : "ready";
      }
    },
    filter: useMemo(() => state.filter.query, [state]),
    flat: useMemo(() => state.rows, [state]),
    active: useMemo(() => state.highlight.activeKey, [state]),
    reset: () => dispatch({
      type: "active.reset"
    }),
    refetch: () => dispatch({
      type: "items.reload"
    }),
    clear: () => dispatch({
      type: "query.change",
      value: ""
    }),
    onInput: (value: string) => dispatch({
      type: "query.change",
      value
    }),
    setActive: (key: string | null) => dispatch({
      type: "active.set",
      key
    }),
    onKeyDown: (event: KeyboardEvent, options?: {
      search?: boolean;
      claimed?: boolean;
    }) => dispatch({
      type: "key.down",
      key: event.key,
      ctrl: event.ctrlKey,
      alt: event.altKey,
      meta: event.metaKey,
      shift: event.shiftKey,
      composing: event.isComposing,
      search: options?.search === true,
      claimed: options?.claimed === true
    }, event)
  };
}

/** Whether a load settled on the rows the list already showed, so its previous state object can be kept. */
function sameRows<T>(next: ListState<T>, previous: ListState<T>) {
  if (next.status !== previous.status || next.filter.query !== previous.filter.query) return false;

  if (next.keys.length !== previous.keys.length) return false;

  if (!next.keys.every((key, index) => key === previous.keys[index])) return false;

  if (next.groups.length !== previous.groups.length) return false;

  return next.groups.every((group, index) => group.category === previous.groups[index].category);
}