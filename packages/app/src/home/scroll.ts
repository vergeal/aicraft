/** @jsxImportSource react */
import { useEffect, useState } from "react";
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
  const headerRefs = new Map<HomeSessionGroup["id"], HTMLDivElement>();
  const headerOffsets = new Map<HomeSessionGroup["id"], number>();
  let viewport: HTMLDivElement | undefined;
  let content: HTMLDivElement | undefined;
  let positionFrame: number | undefined;
  let resizeObserver: ResizeObserver | undefined;
  let stickyTop = HOME_SESSION_HEADER_STICKY_TOP;
  useEffect(() => {
    const items = groups();
    const ids = new Set(items.map(group => group.id));
    headerRefs.forEach((_, id) => {
      if (!ids.has(id)) headerRefs.delete(id);
    });
    headerOffsets.forEach((_, id) => {
      if (!ids.has(id)) headerOffsets.delete(id);
    });
    if (items.length === 0) {
      content = undefined;
      bindResizeObserver();
    }
    queuePositionUpdate();
  }, []);
  useEffect(() => {
    return () => {
      if (positionFrame !== undefined) cancelAnimationFrame(positionFrame);
      resizeObserver?.disconnect();
    };
  }, []);
  function queuePositionUpdate() {
    if (typeof requestAnimationFrame === "undefined") {
      updatePositionCache();
      return;
    }
    if (positionFrame !== undefined) return;
    positionFrame = requestAnimationFrame(() => {
      positionFrame = undefined;
      updatePositionCache();
    });
  }
  function updatePositionCache() {
    if (!viewport) return;
    const header = groups().map(group => headerRefs.get(group.id)).find(element => element !== undefined);
    if (header && typeof getComputedStyle === "function") {
      const top = Number.parseFloat(getComputedStyle(header).top);
      if (Number.isFinite(top)) stickyTop = top;
    }
    groups().forEach(group => {
      const element = headerRefs.get(group.id);
      if (element) headerOffsets.set(group.id, element.offsetTop);
    });
    update(viewport.scrollTop);
  }
  function update(scrollTop: number) {
    const items = groups();
    items.forEach((group, index) => {
      const nextOffset = items.slice(index + 1).map(item => headerOffsets.get(item.id)).find(offset => offset !== undefined);
      const fadeEnd = stickyTop + HOME_SESSION_HEADER_TEXT_HEIGHT;
      const nextTop = nextOffset === undefined ? undefined : nextOffset - scrollTop;
      const opacity = nextTop === undefined ? 1 : Math.max(0, Math.min(1, (nextTop - fadeEnd) / HOME_SESSION_HEADER_FADE_DISTANCE));
      setState("titleOpacity", group.id, Math.round(opacity * 1000) / 1000);
    });
  }
  function bindResizeObserver() {
    resizeObserver?.disconnect();
    if (typeof ResizeObserver === "undefined") return;
    resizeObserver = new ResizeObserver(queuePositionUpdate);
    if (viewport) resizeObserver.observe(viewport);
    if (content) resizeObserver.observe(content);
  }
  function containWheel(event: WheelEvent) {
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
        viewport = element ?? undefined;
        bindResizeObserver();
        queuePositionUpdate();
      },
      update,
      containWheel
    },
    header: {
      setContent: (element: HTMLDivElement | null) => {
        content = element ?? undefined;
        bindResizeObserver();
        queuePositionUpdate();
      },
      setHeader: (id: HomeSessionGroup["id"], element: HTMLDivElement | null) => {
        if (element) headerRefs.set(id, element);
        else headerRefs.delete(id);
        queuePositionUpdate();
      },
      titleOpacity: (id: HomeSessionGroup["id"]) => state.titleOpacity[id] ?? 1
    }
  };
}
export type HomeScrollController = ReturnType<typeof createHomeScrollController>;