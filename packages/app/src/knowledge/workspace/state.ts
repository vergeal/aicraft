import { useState } from "react";
import { createStore } from "@aicraft/ui/state";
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
type WorkspaceStore = {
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
  const store = createStore<WorkspaceStore>({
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
  });
  const [dialog, setDialog] = useState<DialogState>(undefined);
  const [menu, setMenu] = useState<MenuState>(undefined);
  const [toast, setToast] = useState<ToastState>(undefined);
  const [drawer, setDrawer] = useState<{
    libraryID: string;
    path: string;
  }>(undefined);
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
    d.selected = current => checked ? [...new Set([...current, path])] : current.filter(item => item !== path);
  });
  const selectPaths = (paths: ReadonlyArray<string>, checked: boolean) => mutate(store, d => {
    d.selected = current => checked ? [...new Set([...current, ...paths])] : current.filter(path => !paths.includes(path));
  });
  const clearSelection = () => mutate(store, d => {
    d.selected = [];
  });
  const openSearch = () => {
    go("search");
    mutate(store, d => {
      d.searchFocused = store.searchFocused + 1;
    });
  };
  return {
    store,
    setStore,
    dialog,
    openDialog: (next: DialogState) => setDialog(next),
    closeDialog: () => setDialog(),
    menu,
    openMenu: (next: MenuState) => setMenu(next),
    closeMenu: () => setMenu(),
    toast,
    notify: (message: string, actionLabel?: string, onAction?: () => void) => setToast({
      id: Date.now(),
      message,
      actionLabel,
      onAction
    }),
    dismissToast: () => setToast(),
    drawer,
    openDrawer: (libraryID: string, path: string) => setDrawer({
      libraryID,
      path
    }),
    closeDrawer: () => setDrawer(),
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