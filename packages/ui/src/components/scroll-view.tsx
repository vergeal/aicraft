import { useResizeObserver } from "@aicraft/ui/react";
/** @jsxImportSource react */
import { createPortal } from "react-dom";
import { ComponentProps, useEffect } from "react";
import { createStore, mutate, snapshot } from "@aicraft/ui/state";
import { useI18n } from "../context/i18n";
export type ScrollViewThumbVisibility = "hover" | "scroll";
export interface ScrollViewProps extends ComponentProps<"div"> {
  viewportRef?: (el: HTMLDivElement) => void;
  orientation?: "vertical" | "horizontal" | "both";
  /**
   * `hover`: show while hovered or scrolling. `scroll`: show only while scrolling.
   *
   * In most cases, scrolling a container = hovering over it, so this change has no effect.
   * This is a special case to account for the home page scroll, where scrolling a container != hovering over it
   * */
  thumbVisibility?: ScrollViewThumbVisibility;
  /** Mount the thumb into an external track. Scroll metrics still come from this ScrollView. */
  thumbContainer?: HTMLElement;
  /** Element whose hover reveals the thumb. Defaults to the ScrollView root when unset. */
  thumbHoverTarget?: HTMLElement;
  /** Reconcile native scroll geometry before keyboard or scrollbar navigation reads it. */
  onBeforeScroll?: () => void;
  /** Offset/extent correction for a virtualized vertical scrollbar. */
  verticalScrollAdjustment?: number;
}
export const scrollKey = (event: Pick<KeyboardEvent, "key" | "altKey" | "ctrlKey" | "metaKey" | "shiftKey">) => {
  if (event.altKey || event.ctrlKey || event.metaKey) return;
  if (event.shiftKey && event.key !== " ") return;
  switch (event.key) {
    case "PageDown":
      return "page-down";
    case "PageUp":
      return "page-up";
    case "Home":
      return "home";
    case "End":
      return "end";
    case "ArrowUp":
      return "up";
    case "ArrowDown":
      return "down";
    case " ":
      return event.shiftKey ? "page-up" : "page-down";
  }
};
export function canScrollKey(element: HTMLElement, key: NonNullable<ReturnType<typeof scrollKey>>) {
  const up = key === "up" || key === "page-up" || key === "home";
  return up ? element.scrollTop > 0 : element.scrollTop + element.clientHeight < element.scrollHeight;
}
export function scrollKeyOwner(root: HTMLElement, target: EventTarget | null, key: NonNullable<ReturnType<typeof scrollKey>>) {
  const element = target instanceof Element ? target : undefined;
  const owner = element?.closest<HTMLElement>("[data-scrollable]");
  if (!owner || owner === root) return root;
  if (!root.contains(owner)) return owner;
  return canScrollKey(owner, key) ? owner : root;
}
export function isScrollKeyTarget(target: EventTarget | null, key: NonNullable<ReturnType<typeof scrollKey>>) {
  const element = target instanceof HTMLElement ? target : undefined;
  if (!element) return true;
  if (["INPUT", "TEXTAREA", "SELECT"].includes(element.tagName) || element.isContentEditable) return false;
  if ((key === "page-up" || key === "page-down") && element.closest('button, a[href], [role="button"]')) return false;
  return true;
}
export function scrollTopFromThumbPointer(input: {
  pointer: number;
  viewportTop: number;
  grabOffset: number;
  clientHeight: number;
  scrollHeight: number;
  thumbHeight: number;
  /** Viewport height used for max scroll. Defaults to `clientHeight` (track == viewport). */
  scrollClientHeight?: number;
}) {
  return scrollOffsetFromThumbPointer({
    pointer: input.pointer,
    viewportStart: input.viewportTop,
    grabOffset: input.grabOffset,
    clientSize: input.clientHeight,
    scrollSize: input.scrollHeight,
    thumbSize: input.thumbHeight,
    scrollClientSize: input.scrollClientHeight
  });
}
export function scrollOffsetFromThumbPointer(input: {
  pointer: number;
  viewportStart: number;
  grabOffset: number;
  clientSize: number;
  scrollSize: number;
  thumbSize: number;
  scrollClientSize?: number;
  reverse?: boolean;
}) {
  const padding = 8;
  const maxThumbStart = input.clientSize - padding * 2 - input.thumbSize;
  if (maxThumbStart <= 0) return 0;
  const thumbStart = Math.max(0, Math.min(input.pointer - input.viewportStart - padding - input.grabOffset, maxThumbStart));
  const progress = input.reverse ? 1 - thumbStart / maxThumbStart : thumbStart / maxThumbStart;
  return progress * Math.max(0, input.scrollSize - (input.scrollClientSize ?? input.clientSize));
}

/**
 * A scroll container that draws its own thumb, for a thumb in an external track or one corrected for virtualized
 * rows. Everything else scrolls with a plain `overflow: auto` element, which `styles/scrollbar.css` already styles.
 */
export function ScrollView({
  className,
  children,
  viewportRef,
  orientation,
  thumbVisibility,
  thumbContainer,
  thumbHoverTarget,
  onBeforeScroll,
  verticalScrollAdjustment,
  style,
  ...events
}: ScrollViewProps) {
  const i18n = useI18n();
  const merged = {
    orientation: orientation ?? "vertical" as const,
    thumbVisibility: thumbVisibility ?? "hover" as const
  };
  let rootRef!: HTMLDivElement;
  let viewportElement!: HTMLDivElement;
  let verticalThumbRef!: HTMLDivElement;
  let horizontalThumbRef!: HTMLDivElement;
  const thumbMount = () => thumbContainer;
  const thumbHover = () => thumbHoverTarget;
  const hoverRoot = () => !thumbHoverTarget && !thumbContainer;
  const store = createStore({
    isHovered: false,
    dragging: undefined as "vertical" | "horizontal" | undefined,
    isScrolling: false,
    verticalThumbSize: 0,
    verticalThumbStart: 0,
    showVerticalThumb: false,
    horizontalThumbSize: 0,
    horizontalThumbStart: 0,
    showHorizontalThumb: false
  });
  const isHovered = () => snapshot(store).isHovered;
  const isDragging = () => snapshot(store).dragging !== undefined;
  const isScrolling = () => snapshot(store).isScrolling;
  const vertical = () => orientation === "vertical" || orientation === "both";
  const horizontal = () => orientation === "horizontal" || orientation === "both";
  let scrollIdleTimer: ReturnType<typeof setTimeout> | undefined;
  const markScrolling = () => {
    mutate(store, d => {
      d.isScrolling = true;
    });
    if (scrollIdleTimer !== undefined) clearTimeout(scrollIdleTimer);
    scrollIdleTimer = setTimeout(() => mutate(store, d => {
      d.isScrolling = false;
    }), 800);
  };
  const thumbVisible = () => {
    if (isDragging()) return true;
    if (isScrolling()) return true;
    return thumbVisibility === "hover" && isHovered();
  };
  useEffect(() => {
    return () => {
      if (scrollIdleTimer !== undefined) clearTimeout(scrollIdleTimer);
    };
  }, []);
  const updateThumb = () => {
    if (!viewportElement) return;
    const trackPadding = 8;
    const minThumbSize = 32;
    if (vertical()) {
      const adjustment = verticalScrollAdjustment ?? 0;
      const scrollHeight = viewportElement.scrollHeight + adjustment;
      const trackSize = Math.max(0, (thumbMount()?.clientHeight || viewportElement.clientHeight) - trackPadding * 2);
      const size = trackSize ? Math.min(trackSize, Math.max(viewportElement.clientHeight / scrollHeight * trackSize, minThumbSize)) : 0;
      const maxScroll = scrollHeight - viewportElement.clientHeight;
      const maxStart = trackSize - size;
      mutate(store, d => {
        d.showVerticalThumb = maxScroll > 0;
      });
      mutate(store, d => {
        d.verticalThumbSize = size;
      });
      setState("verticalThumbStart", trackPadding + (maxScroll > 0 ? (viewportElement.scrollTop + adjustment) / maxScroll * maxStart : 0));
    } else {
      mutate(store, d => {
        d.showVerticalThumb = false;
      });
    }
    if (horizontal()) {
      const trackSize = Math.max(0, (thumbMount()?.clientWidth || viewportElement.clientWidth) - trackPadding * 2);
      const size = trackSize ? Math.min(trackSize, Math.max(viewportElement.clientWidth / viewportElement.scrollWidth * trackSize, minThumbSize)) : 0;
      const maxScroll = viewportElement.scrollWidth - viewportElement.clientWidth;
      const maxStart = trackSize - size;
      const rtl = getComputedStyle(viewportRef).direction === "rtl";
      const offset = Math.max(0, Math.min(rtl ? -viewportElement.scrollLeft : viewportElement.scrollLeft, maxScroll));
      const start = maxScroll > 0 ? offset / maxScroll * maxStart : 0;
      mutate(store, d => {
        d.showHorizontalThumb = maxScroll > 0;
      });
      mutate(store, d => {
        d.horizontalThumbSize = size;
      });
      mutate(store, d => {
        d.horizontalThumbStart = trackPadding + (rtl ? maxStart - start : start);
      });
    } else {
      mutate(store, d => {
        d.showHorizontalThumb = false;
      });
    }
  };
  useEffect(() => {
    if (viewportRef) {
      viewportRef(viewportRef);
    }

    // The observer reports every target once when it starts observing (including a thumb mount that
    // appears later), after layout. Measuring here as well would force a synchronous layout per
    // ScrollView while the page is still rendering.
    useResizeObserver(() => [viewportRef, viewportRef.firstElementChild, thumbMount()].filter(Boolean) as HTMLElement[], updateThumb);
  }, []);

  // Inputs that change the thumb without resizing anything: re-measure on change, but leave the
  // first measurement to the observer.
  useEffect(() => {
    updateThumb();
  }, [[() => verticalScrollAdjustment, vertical, horizontal, thumbMount]]);
  useEffect(() => {
    if (!horizontal() || !viewportRef) return;
    const observer = new MutationObserver(updateThumb);
    observer.observe(viewportRef, {
      childList: true,
      subtree: true,
      characterData: true
    });
    useEffect(() => {
      return () => observer.disconnect();
    }, []);
  }, []);
  useEffect(() => {
    const target = thumbHover();
    if (!target) return;
    const enter = () => mutate(store, d => {
      d.isHovered = true;
    });
    const leave = () => mutate(store, d => {
      d.isHovered = false;
    });
    target.addEventListener("pointerenter", enter);
    target.addEventListener("pointerleave", leave);
    useEffect(() => {
      return () => {
        target.removeEventListener("pointerenter", enter);
        target.removeEventListener("pointerleave", leave);
        mutate(store, d => {
          d.isHovered = false;
        });
      };
    }, []);
  }, []);
  const prepareScroll = () => {
    if (onBeforeScroll) {
      onBeforeScroll();
      updateThumb();
    }
  };
  const onThumbPointerDown = (axis: "vertical" | "horizontal", e: PointerEvent) => {
    e.preventDefault();
    e.stopPropagation();
    prepareScroll();
    mutate(store, d => {
      d.dragging = axis;
    });
    const thumb = axis === "vertical" ? verticalThumbRef : horizontalThumbRef;
    const grabOffset = axis === "vertical" ? e.clientY - thumb.getBoundingClientRect().top : e.clientX - thumb.getBoundingClientRect().left;
    const track = thumbMount() ?? viewportRef;
    thumb.setPointerCapture(e.pointerId);
    const onPointerMove = (e: PointerEvent) => {
      prepareScroll();
      const vertical = axis === "vertical";
      const rtl = !vertical && getComputedStyle(viewportRef).direction === "rtl";
      const offset = scrollOffsetFromThumbPointer({
        pointer: vertical ? e.clientY : e.clientX,
        viewportStart: vertical ? track.getBoundingClientRect().top : track.getBoundingClientRect().left,
        grabOffset,
        clientSize: vertical ? track.clientHeight : track.clientWidth,
        scrollClientSize: vertical ? viewportElement.clientHeight : viewportElement.clientWidth,
        scrollSize: vertical ? viewportElement.scrollHeight : viewportElement.scrollWidth,
        thumbSize: vertical ? snapshot(store).verticalThumbSize : snapshot(store).horizontalThumbSize,
        reverse: rtl
      });
      if (vertical) {
        viewportElement.scrollTop = offset;
        return;
      }
      viewportElement.scrollLeft = rtl ? -offset : offset;
    };
    const done = (e: PointerEvent) => {
      mutate(store, d => {
        d.dragging = undefined;
      });
      thumb.releasePointerCapture(e.pointerId);
      thumb.removeEventListener("pointermove", onPointerMove);
      thumb.removeEventListener("pointerup", done);
      thumb.removeEventListener("pointercancel", done);
    };
    thumb.addEventListener("pointermove", onPointerMove);
    thumb.addEventListener("pointerup", done);
    thumb.addEventListener("pointercancel", done);
  };
  const renderVerticalThumb = () => <div ref={el => {
    verticalThumbRef = el;
  }} onPointerDown={event => onThumbPointerDown("vertical", event)} className="scroll-view__thumb" data-orientation="vertical" data-visible={thumbVisible()} data-dragging={snapshot(store).dragging === "vertical"} style={{
    height: `${snapshot(store).verticalThumbSize}px`,
    transform: `translateY(${snapshot(store).verticalThumbStart}px)`,
    "z-index": 100 // ensure it displays over content
  }} />;
  const renderHorizontalThumb = () => <div ref={el => {
    horizontalThumbRef = el;
  }} onPointerDown={event => onThumbPointerDown("horizontal", event)} className="scroll-view__thumb" data-orientation="horizontal" data-visible={thumbVisible()} data-dragging={snapshot(store).dragging === "horizontal"} style={{
    width: `${snapshot(store).horizontalThumbSize}px`,
    transform: `translateX(${snapshot(store).horizontalThumbStart}px)`,
    "z-index": 100
  }} />;

  // Keybinds implementation
  // We ensure the viewport has a tabindex so it can receive focus
  // Keyboard scrolling jumps immediately, like the wheel, instead of animating.
  const onKeyDown = (e: KeyboardEvent) => {
    // If user is focused on an input inside the scroll view, don't hijack keys
    if (document.activeElement && ["INPUT", "TEXTAREA", "SELECT"].includes(document.activeElement.tagName)) {
      return;
    }
    const next = scrollKey(e);

    // Modified navigation (for example Ctrl+Home) stays native, but must read
    // the same reconciled geometry as the keys handled by this component.
    const intent = next ?? scrollKey({
      key: e.key,
      shiftKey: e.key === " " && e.shiftKey,
      altKey: false,
      ctrlKey: false,
      metaKey: false
    });
    if (!intent) return;
    if (!isScrollKeyTarget(e.target, intent)) return;
    if (scrollKeyOwner(viewportRef, e.target, intent) !== viewportRef) return;
    prepareScroll();
    if (!next) return;
    const scrollAmount = viewportElement.clientHeight * 0.8;
    const lineAmount = 40;
    switch (next) {
      case "page-down":
        e.preventDefault();
        viewportElement.scrollBy({
          top: scrollAmount
        });
        break;
      case "page-up":
        e.preventDefault();
        viewportElement.scrollBy({
          top: -scrollAmount
        });
        break;
      case "home":
        e.preventDefault();
        viewportElement.scrollTo({
          top: 0
        });
        break;
      case "end":
        e.preventDefault();
        viewportElement.scrollTo({
          top: viewportElement.scrollHeight
        });
        break;
      case "up":
        e.preventDefault();
        viewportElement.scrollBy({
          top: -lineAmount
        });
        break;
      case "down":
        e.preventDefault();
        viewportElement.scrollBy({
          top: lineAmount
        });
        break;
    }
  };
  return <div ref={(el) => { if (el) rootRef = el }} className={`scroll-view ${className || ""}`} data-orientation={orientation} style={style} onPointerEnter={() => {
    if (hoverRoot()) mutate(store, d => {
      d.isHovered = true;
    });
  }} onPointerLeave={() => {
    if (hoverRoot()) mutate(store, d => {
      d.isHovered = false;
    });
  }} {...rest}>
      {/* Viewport */}
      <div
        ref={(el) => {
          if (el) viewportElement = el
          viewportRef?.(el)
        }}
        className="scroll-view__viewport"
        data-scrollable
        onScroll={e => {
      updateThumb();
      markScrolling();
      if (typeof events.onScroll === "function") events.onScroll(e as any);
    }}
    // Passive so the compositor never waits on the main thread to scroll; onWheel cannot cancel.
    on:wheel={{
      passive: true,
      handleEvent: e => {
        markScrolling();
        const handler = events.onWheel;
        if (typeof handler === "function") handler(e as any);
        if (Array.isArray(handler)) handler[0](handler[1], e as any);
      }
    }} onTouchStart={events.onTouchStart as any} onTouchMove={events.onTouchMove as any} onTouchEnd={events.onTouchEnd as any} onTouchCancel={events.onTouchCancel as any} onPointerDown={events.onPointerDown as any} onClick={events.onClick as any} tabIndex={0} role="region" aria-label={i18n.t("ui.scrollView.ariaLabel")} onKeyDown={e => {
      onKeyDown(e);
      if (typeof events.onKeyDown === "function") events.onKeyDown(e as any);
    }}>
        {children}
      </div>

      {/* Thumb Overlay — optionally portaled into an external track */}
      {snapshot(store).showVerticalThumb && (thumbMount() ? createPortal(renderVerticalThumb(), thumbMount()) : renderVerticalThumb())}
      {snapshot(store).showHorizontalThumb && (thumbMount() ? createPortal(renderHorizontalThumb(), thumbMount()) : renderHorizontalThumb())}
    </div>;
}