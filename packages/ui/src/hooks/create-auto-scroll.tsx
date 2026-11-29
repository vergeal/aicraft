import { useEventListener, useResizeObserver } from "@aicraft/ui/react";
/** @jsxImportSource react */
import { useEffect } from "react";
import { createStore, mutate, snapshot } from "@aicraft/ui/state";
export interface AutoScrollOptions {
  working: () => boolean;
  onUserInteracted?: () => void;
  overflowAnchor?: "none" | "auto" | "dynamic";
  bottomThreshold?: number;
}
export function createAutoScroll(options: AutoScrollOptions) {
  let settling = false;
  let settleTimer: ReturnType<typeof setTimeout> | undefined;
  let autoTimer: ReturnType<typeof setTimeout> | undefined;
  let auto: {
    top: number;
    time: number;
  } | undefined;
  const threshold = () => options.bottomThreshold ?? 10;
  const store = createStore({
    contentRef: undefined as HTMLElement | undefined,
    scrollRef: undefined as HTMLElement | undefined,
    userScrolled: false
  });
  const active = () => options.working() || settling;
  const distanceFromBottom = (el: HTMLElement) => {
    return el.scrollHeight - el.clientHeight - el.scrollTop;
  };
  const canScroll = (el: HTMLElement) => {
    return el.scrollHeight - el.clientHeight > 1;
  };

  // Browsers can dispatch scroll events asynchronously. If new content arrives
  // between us calling `scrollTo()` and the subsequent `scroll` event firing,
  // the handler can see a non-zero `distanceFromBottom` and incorrectly assume
  // the user scrolled.
  const markAuto = (el: HTMLElement) => {
    auto = {
      top: Math.max(0, el.scrollHeight - el.clientHeight),
      time: Date.now()
    };
    if (autoTimer) clearTimeout(autoTimer);
    autoTimer = setTimeout(() => {
      auto = undefined;
      autoTimer = undefined;
    }, 1500);
  };
  const isAuto = (el: HTMLElement) => {
    const a = auto;
    if (!a) return false;
    if (Date.now() - a.time > 1500) {
      auto = undefined;
      return false;
    }
    return Math.abs(el.scrollTop - a.top) < 2;
  };
  const scrollToBottomNow = (behavior: ScrollBehavior) => {
    const el = snapshot(store).scrollRef;
    if (!el) return;
    markAuto(el);
    if (behavior === "smooth") {
      el.scrollTo({
        top: el.scrollHeight,
        behavior
      });
      return;
    }

    // `scrollTop` assignment bypasses any CSS `scroll-behavior: smooth`.
    el.scrollTop = el.scrollHeight;
  };
  const scrollToBottom = (force: boolean) => {
    if (!force && !active()) return;
    if (force && snapshot(store).userScrolled) mutate(store, d => {
      d.userScrolled = false;
    });
    const el = snapshot(store).scrollRef;
    if (!el) return;
    if (!force && snapshot(store).userScrolled) return;
    const distance = distanceFromBottom(el);
    if (distance < 2) {
      markAuto(el);
      return;
    }

    // For auto-following content we prefer immediate updates to avoid
    // visible "catch up" animations while content is still settling.
    scrollToBottomNow("auto");
  };
  const stop = () => {
    const el = snapshot(store).scrollRef;
    if (!el) return;
    if (!canScroll(el)) {
      if (snapshot(store).userScrolled) mutate(store, d => {
        d.userScrolled = false;
      });
      return;
    }
    if (snapshot(store).userScrolled) return;
    mutate(store, d => {
      d.userScrolled = true;
    });
    options.onUserInteracted?.();
  };
  const handleWheel = (e: WheelEvent) => {
    if (e.deltaY >= 0) return;
    // If the user is scrolling within a nested scrollable region (tool output,
    // code block, etc), don't treat it as leaving the "follow bottom" mode.
    // Those regions opt in via `data-scrollable`.
    const el = snapshot(store).scrollRef;
    const target = e.target instanceof Element ? e.target : undefined;
    const nested = target?.closest("[data-scrollable]");
    if (el && nested && nested !== el) return;
    stop();
  };
  const handleScroll = () => {
    const el = snapshot(store).scrollRef;
    if (!el) return;
    if (!canScroll(el)) {
      if (snapshot(store).userScrolled) mutate(store, d => {
        d.userScrolled = false;
      });
      return;
    }
    if (distanceFromBottom(el) < threshold()) {
      if (snapshot(store).userScrolled) mutate(store, d => {
        d.userScrolled = false;
      });
      return;
    }

    // Ignore scroll events triggered by our own scrollToBottom calls.
    if (!snapshot(store).userScrolled && isAuto(el)) {
      scrollToBottom(false);
      return;
    }
    stop();
  };
  const handleInteraction = () => {
    if (!active()) return;
    const selection = window.getSelection();
    if (selection && selection.toString().length > 0) {
      stop();
    }
  };
  const updateOverflowAnchor = (el: HTMLElement) => {
    const mode = options.overflowAnchor ?? "dynamic";
    if (mode === "none") {
      el.style.overflowAnchor = "none";
      return;
    }
    if (mode === "auto") {
      el.style.overflowAnchor = "auto";
      return;
    }
    el.style.overflowAnchor = snapshot(store).userScrolled ? "auto" : "none";
  };
  useResizeObserver(() => snapshot(store).contentRef, () => {
    const el = snapshot(store).scrollRef;
    if (el && !canScroll(el)) {
      if (snapshot(store).userScrolled) mutate(store, d => {
        d.userScrolled = false;
      });
      return;
    }
    if (!active()) return;
    if (snapshot(store).userScrolled) return;
    // ResizeObserver fires after layout, before paint.
    // Keep the bottom locked in the same frame to avoid visible
    // "jump up then catch up" artifacts while streaming content.
    scrollToBottom(false);
  });
  useEffect(() => {
    const el = snapshot(store).scrollRef;
    if (!el) return;
    const root = el.closest("main");
    if (!root) return;
    let connected = el.isConnected;
    const contains = (node: Node) => node === el || node instanceof Element && node.contains(el);
    const observer = new MutationObserver(records => {
      records.forEach(record => {
        if ([...record.removedNodes].some(contains)) connected = false;
        if (!record.addedNodes.length || ![...record.addedNodes].some(contains)) return;
        const reattached = !connected;
        connected = true;
        if (reattached) scrollToBottom(false);
      });
    });
    observer.observe(root, {
      childList: true
    });
    useEffect(() => {
      return () => observer.disconnect();
    }, []);
  }, []);
  useEffect(() => {
    const working = options.working;
    settling = false;
    if (settleTimer) clearTimeout(settleTimer);
    settleTimer = undefined;
    if (working) {
      if (!snapshot(store).userScrolled) scrollToBottom(true);
      return;
    }
    settling = true;
    settleTimer = setTimeout(() => {
      settling = false;
    }, 300);
  }, [options.working]);
  useEffect(() => {
    // Track `userScrolled` even before `scrollRef` is attached, so we can
    // update overflow anchoring once the element exists.
    snapshot(store).userScrolled;
    const el = snapshot(store).scrollRef;
    if (!el) return;
    updateOverflowAnchor(el);
  }, []);
  useEventListener(() => snapshot(store).scrollRef, "wheel", handleWheel, {
    passive: true
  });
  useEffect(() => {
    return () => {
      if (settleTimer) clearTimeout(settleTimer);
      if (autoTimer) clearTimeout(autoTimer);
    };
  }, []);
  return {
    scrollRef: (el: HTMLElement | undefined) => mutate(store, d => {
      d.scrollRef = el;
    }),
    contentRef: (el: HTMLElement | undefined) => mutate(store, d => {
      d.contentRef = el;
    }),
    handleScroll,
    handleInteraction,
    pause: stop,
    resume: () => {
      if (snapshot(store).userScrolled) mutate(store, d => {
        d.userScrolled = false;
      });
      scrollToBottom(true);
    },
    scrollToBottom: () => scrollToBottom(false),
    forceScrollToBottom: () => scrollToBottom(true),
    userScrolled: () => snapshot(store).userScrolled
  };
}