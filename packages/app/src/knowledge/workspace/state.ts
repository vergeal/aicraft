import { useState } from "react";
import { createStore, mutate } from "@aicraft/ui/state"
import { useStore, useStoreOnce } from "@aicraft/ui/state/react";
import type { IconName } from "./bits";
import type { FileTypeGroup } from "./format";
export type WorkspaceView = "libraries" | "library" | "search" | "jobs" | "agents";

/** The library list has three datasets: everything, pinned entries, and removed documents. */
export type LibraryCollection = "libraries" | "favorites" | "trash";
export type FileStatusFilter = "all" | "ready" | "busy" | "flag";
export type FileSort = "updated" | "name" | "size";
export type LibrarySort = "updated" | "name" | "count";
export type JobTab = "active" | "failed" | "done";
export type MenuItem = {
  label: string;
  icon?: IconName;
  danger?: boolean;
  checked?: boolean;
  onSelect: () => void;
} | {
  separator: true;
};
export type MenuState = {
  x: number;
  y: number;
  items: MenuItem[];
};
export type ToastState = {
  id: number;
  message: string;
  actionLabel?: string;
  onAction?: () => void;
};
export type DialogState = {
  type: "new-library";
} | {
  type: "rename-library";
  libraryID: string;
} | {
  type: "delete-library";
  libraryID: string;
} | {
  type: "settings";
  libraryID: string;
} | {
  type: "new-folder";
  libraryID: string;
} | {
  type: "move";
  libraryID: string;
  paths: string[];
} | {
  type: "rename-file";
  libraryID: string;
  path: string;
} | {
  type: "confirm-delete";
  libraryID: string;
  paths: string[];
} | {
  type: "confirm-purge";
  libraryID: string;
  path: string;
} | {
  type: "confirm-empty-trash";
};
export type WorkspaceStore = {
  view: WorkspaceView;
  collection: LibraryCollection;
  libraryID: string | undefined;
  docPath: string | undefined;
  folder: string;
  type: FileTypeGroup | "all";
  status: FileStatusFilter;
  sort: FileSort;
  query: string;
  selected: string[];
  jobTab: JobTab;
  agentLibraryID: string | undefined;
  libraryQuery: string;
  librarySort: LibrarySort;
  searchQuery: string;
  searchLibraries: string[];
  searchFocused: number;
};

/**
 * The workspace's own navigation and selection. Library content stays in the knowledge store, so
 * this state only holds what the user is looking at and which documents they picked.
 */
export function createWorkspaceState() {
  // A bare `createStore` per render replaced the store — and the open library, filters and selection in it — on
  // every re-render of the workspace provider.
  const store = useStoreOnce(() => createStore<WorkspaceStore>({
    view: "libraries",
    collection: "libraries",
    libraryID: undefined,
    docPath: undefined,
    folder: "all",
    type: "all",
    status: "all",
    sort: "updated",
    query: "",
    selected: [],
    jobTab: "active",
    agentLibraryID: undefined,
    libraryQuery: "",
    librarySort: "updated",
    searchQuery: "",
    searchLibraries: [],
    searchFocused: 0
  }));
  const [dialog, setDialog] = useState<DialogState | undefined>(undefined);
  const [menu, setMenu] = useState<MenuState | undefined>(undefined);
  const [toast, setToast] = useState<ToastState | undefined>(undefined);
  const [drawer, setDrawer] = useState<{
    libraryID: string;
    path: string;
  } | undefined>(undefined);
  const [dragging, setDragging] = useState(false);
  const go = (view: WorkspaceView) => {
    mutate(store, d => {
      d.view = view;
    });
    if (view !== "library") mutate(store, d => {
      d.selected = [];
    });
  };
  const openLibrary = (libraryID: string) => {
    mutate(store, d => {
      d.libraryID = libraryID;
      d.view = "library";
      d.folder = "all";
      d.type = "all";
      d.status = "all";
      d.query = "";
      d.selected = [];
      d.docPath = undefined;
    });
  };
  const closeLibrary = () => {
    mutate(store, d => {
      d.libraryID = undefined;
      d.docPath = undefined;
    });
    go("libraries");
  };

  /** A document opens in a drawer over the view the user is already reading. */
  const openDoc = (libraryID: string, path: string) => {
    mutate(store, d => {
      d.libraryID = libraryID;
      d.docPath = path;
    });
  };
  const closeDoc = () => mutate(store, d => {
    d.docPath = undefined;
  });
  const clearFileFilters = () => mutate(store, d => {
    d.folder = "all";
    d.type = "all";
    d.status = "all";
    d.query = "";
    d.selected = [];
  });
  const toggleSelected = (path: string, checked: boolean) => mutate(store, d => {
    d.selected = checked ? [...new Set([...d.selected, path])] : d.selected.filter(item => item !== path);
  });
  const selectPaths = (paths: ReadonlyArray<string>, checked: boolean) => mutate(store, d => {
    d.selected = checked ? [...new Set([...d.selected, ...paths])] : d.selected.filter(candidate => !paths.includes(candidate));
  });
  const clearSelection = () => mutate(store, d => {
    d.selected = [];
  });
  const openSearch = () => {
    go("search");
    mutate(store, d => {
      d.searchFocused += 1;
    });
  };
  return {
    store,
    /**
     * Reads one field of the workspace navigation state as a subscription.
     * A component that renders the field must read it through here: the store
     * itself is a plain zustand store, so reading `store.x` directly returns
     * the value at that render and never updates.
     */
    useStore: <T,>(selector: (state: WorkspaceStore) => T) => useStore(store, selector),
    /**
     * Solid's store setter, kept as one call because the views write one field
     * at a time. A partial object merges and a function receives the previous
     * value, which is what the call sites already assume.
     */
    setStore: <K extends keyof WorkspaceStore>(
      key: K | Partial<WorkspaceStore>,
      value?: WorkspaceStore[K] | ((current: WorkspaceStore[K]) => WorkspaceStore[K]),
    ) =>
      mutate(store, (d) => {
        if (typeof key === "object") {
          Object.assign(d, key)
          return
        }
        // SAFETY: `key` indexes the same record `d` is a draft of, and the
        // caller passes the type that field holds.
        ;(d as Record<string, unknown>)[key] =
          typeof value === "function" ? (value as (current: unknown) => unknown)(d[key]) : value
      }),
    dialog,
    openDialog: (next: DialogState) => setDialog(next),
    closeDialog: () => setDialog(undefined),
    menu,
    openMenu: (next: MenuState) => setMenu(next),
    closeMenu: () => setMenu(undefined),
    toast,
    notify: (message: string, actionLabel?: string, onAction?: () => void) => setToast({
      id: Date.now(),
      message,
      actionLabel,
      onAction
    }),
    dismissToast: () => setToast(undefined),
    drawer,
    openDrawer: (libraryID: string, path: string) => setDrawer({
      libraryID,
      path
    }),
    closeDrawer: () => setDrawer(undefined),
    dragging,
    setDragging,
    go,
    openLibrary,
    closeLibrary,
    openDoc,
    closeDoc,
    clearFileFilters,
    toggleSelected,
    selectPaths,
    clearSelection,
    openSearch
  };
}
export type WorkspaceState = ReturnType<typeof createWorkspaceState>;