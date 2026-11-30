/** @jsxImportSource react */
import { useEffect, useRef, useState } from "react";
import { Accessor } from "@aicraft/ui/react";
import type { HomeSessionGroup } from "./sessions/controller";
import { useStoreState } from "@/runtime/persistence/set-store";
const HOME_SESSION_HEADER_STICKY_TOP = 12;
const HOME_SESSION_HEADER_TEXT_HEIGHT = 16;
const HOME_SESSION_HEADER_FADE_DISTANCE = 16;
export function createHomeScrollController(groups: Accessor<HomeSessionGroup[]>) {
  const [thumbTrack, setThumbTrack] = useState<HTMLDivElement | undefined>(undefined);
  const [hoverTarget, setHoverTarget] = useState<HTMLElement | undefined>(undefined);
  const [state, setState] = useStoreState({
    titleOpacity: {} as Partial<Record<HomeSessionGroup["id"], number>>
  });
  // The measured nodes and the observers watching them have to outlive a render. Held in `let`s before, every
  // render started from empty maps and no viewport: the header refs a previous render registered were lost (so the
  // sticky titles never faded) and each render left an orphaned ResizeObserver behind.
  const live = useRef({
    headerRefs: new Map<HomeSessionGroup["id"], HTMLDivElement>(),
    headerOffsets: new Map<HomeSessionGroup["id"], number>(),
    viewport: undefined as HTMLDivElement | undefined,
    content: undefined as HTMLDivElement | undefined,
    positionFrame: undefined as number | undefined,
    resizeObserver: undefined as ResizeObserver | undefined,
    stickyTop: HOME_SESSION_HEADER_STICKY_TOP
  });
  // Keyed on the group identities: a group that arrives later carries a header the previous pass never measured, so
  // the sticky title would keep the offsets of the set it saw on mount.
  const groupKey = groups().map(group => group.id).join("\n");
  useEffect(() => {
    const current = live.current;
    const items = groups();
    const ids = new Set(items.map(group => group.id));
    current.headerRefs.forEach((_, id) => {
      if (!ids.has(id)) current.headerRefs.delete(id);
    });
    current.headerOffsets.forEach((_, id) => {
      if (!ids.has(id)) current.headerOffsets.delete(id);
    });
    if (items.length === 0) {
      current.content = undefined;
      bindResizeObserver();
    }
    queuePositionUpdate();
  }, [groupKey]);
  useEffect(() => {
    const current = live.current;
    return () => {
      if (current.positionFrame !== undefined) cancelAnimationFrame(current.positionFrame);
      current.resizeObserver?.disconnect();
    };
  }, []);
  function queuePositionUpdate() {
    if (typeof requestAnimationFrame === "undefined") {
      updatePositionCache();
      return;
    }
    const current = live.current;
    if (current.positionFrame !== undefined) return;
    current.positionFrame = requestAnimationFrame(() => {
      current.positionFrame = undefined;
      updatePositionCache();
    });
  }
  function updatePositionCache() {
    const current = live.current;
    if (!current.viewport) return;
    const header = groups().map(group => current.headerRefs.get(group.id)).find(element => element !== undefined);
    if (header && typeof getComputedStyle === "function") {
      const top = Number.parseFloat(getComputedStyle(header).top);
      if (Number.isFinite(top)) current.stickyTop = top;
    }
    groups().forEach(group => {
      const element = current.headerRefs.get(group.id);
      if (element) current.headerOffsets.set(group.id, element.offsetTop);
    });
    update(current.viewport.scrollTop);
  }
  function update(scrollTop: number) {
    const items = groups();
    const current = live.current;
    items.forEach((group, index) => {
      const nextOffset = items.slice(index + 1).map(item => current.headerOffsets.get(item.id)).find(offset => offset !== undefined);
      const fadeEnd = current.stickyTop + HOME_SESSION_HEADER_TEXT_HEIGHT;
      const nextTop = nextOffset === undefined ? undefined : nextOffset - scrollTop;
      const opacity = nextTop === undefined ? 1 : Math.max(0, Math.min(1, (nextTop - fadeEnd) / HOME_SESSION_HEADER_FADE_DISTANCE));
      setState("titleOpacity", group.id, Math.round(opacity * 1000) / 1000);
    });
  }
  function bindResizeObserver() {
    const current = live.current;
    current.resizeObserver?.disconnect();
    if (typeof ResizeObserver === "undefined") return;
    current.resizeObserver = new ResizeObserver(queuePositionUpdate);
    if (current.viewport) current.resizeObserver.observe(current.viewport);
    if (current.content) current.resizeObserver.observe(current.content);
  }
  function containWheel(event: WheelEvent) {
    const viewport = live.current.viewport;
    if (!viewport) return;
    if (event.defaultPrevented || event.ctrlKey || !event.deltaY) return;
    if (!(event.target instanceof Element)) return;
    const scrollable = event.target.closest<HTMLElement>("[data-scrollable]");
    if (scrollable !== viewport && scrollable && (event.deltaY < 0 ? scrollable.scrollTop > 0 : scrollable.scrollTop < scrollable.scrollHeight - scrollable.clientHeight)) return;
    event.preventDefault();
  }
  return {
    viewport: {
      thumbTrack,
      hoverTarget,
      setThumbTrack: (element: HTMLDivElement | null) => setThumbTrack(element ?? undefined),
      setHoverTarget: (element: HTMLElement | null) => setHoverTarget(element ?? undefined),
      setViewport: (element: HTMLDivElement | null) => {
        live.current.viewport = element ?? undefined;
        bindResizeObserver();
        queuePositionUpdate();
      },
      update,
      containWheel
    },
    header: {
      setContent: (element: HTMLDivElement | null) => {
        live.current.content = element ?? undefined;
        bindResizeObserver();
        queuePositionUpdate();
      },
      setHeader: (id: HomeSessionGroup["id"], element: HTMLDivElement | null) => {
        if (element) live.current.headerRefs.set(id, element);
        else live.current.headerRefs.delete(id);
        queuePositionUpdate();
      },
      titleOpacity: (id: HomeSessionGroup["id"]) => state.titleOpacity[id] ?? 1
    }
  };
}
export type HomeScrollController = ReturnType<typeof createHomeScrollController>;
