/** @jsxImportSource react */
import { useCallback, useEffect, useRef, useState } from "react";

/** Fits the location names, then the actions' details, before allowing the session title to truncate. */
export function useSessionHeaderFit() {
  const [fit, setFit] = useState({
    collapse: 0,
    compact: false,
  });
  // The fit reads the latest result while measuring, so it also lives in a ref.
  const latest = useRef(fit);
  latest.current = fit;
  let root: HTMLDivElement | undefined
  // One identity for the component's lifetime. An inline callback ref is detached and re-attached on every render,
  // because React compares the ref by identity.
  const attach = useCallback((element: HTMLDivElement | null) => {
    root = element ?? undefined
  }, []);
  // Compact actions drop their details, so their last expanded width is what expanding them again takes back.
  let expandedActions = 0;
  useEffect(() => {
    const element = root
    if (!element) return
    const fit = () => {
      const location = element.querySelector<HTMLElement>(".session-header-location");
      const title = element.querySelector<HTMLElement>(".session-header-title");
      const measure = element.querySelector<HTMLElement>(".session-header-title-measure > span");
      const actions = element.querySelector<HTMLElement>(".session-header-actions");
      const trigger = element.querySelector<HTMLElement>('[data-slot="session-location-trigger"]');
      const project = trigger?.querySelector<HTMLElement>('[data-slot="session-location-project"]');
      const worktree = trigger?.querySelector<HTMLElement>('[data-slot="session-location-worktree"]');
      if (!location || !title || !measure || !trigger || !project || !element.clientWidth) return;
      const gap = Number.parseFloat(getComputedStyle(trigger).columnGap);
      const projectWidth = project.getBoundingClientRect().width + gap;
      const worktreeWidth = worktree ? worktree.getBoundingClientRect().width + gap : 0;

      // Hidden labels retain their intrinsic width, so fitting never depends on a previous truncation.
      const expanded = location.getBoundingClientRect().width + (latest.current.collapse >= 1 ? worktreeWidth : 0) + (latest.current.collapse >= 2 ? projectWidth : 0);

      // Ancestors can fill the space a hidden name freed. Apply their cap to each reconstructed candidate.
      const max = getComputedStyle(location).maxInlineSize;
      const limit = max === "none" ? Number.POSITIVE_INFINITY : Number.parseFloat(max) * (max.endsWith("%") ? element.getBoundingClientRect().width / 100 : 1);
      const children = [...title.children].filter(element => !element.matches(".session-header-title-measure") && getComputedStyle(element).display !== "none");
      const titleWidth = children.reduce((width, element) => {
        if (element.matches('[data-slot="session-header-gap"]')) return width;
        if (element.matches("h1, input")) return width + measure.getBoundingClientRect().width;
        const style = getComputedStyle(element);
        return width + element.getBoundingClientRect().width + Number.parseFloat(style.marginInlineStart) + Number.parseFloat(style.marginInlineEnd);
      }, Math.max(0, children.length - 1) * Number.parseFloat(getComputedStyle(title).columnGap));
      const actionsWidth = actions?.getBoundingClientRect().width ?? 0;
      if (!latest.current.compact) expandedActions = actionsWidth;

      // Everything outside these two sections is reserved for actions, separators and their spacing. Candidates are
      // fitted against expanded actions, so compact actions expand again once the title fits beside them.
      const available = location.getBoundingClientRect().width + title.getBoundingClientRect().width - titleWidth - (latest.current.compact ? Math.max(0, expandedActions - actionsWidth) : 0);
      const fits = (width: number) => Math.min(width, limit) <= available;
      const collapse = fits(expanded) ? 0 : worktree && fits(expanded - worktreeWidth) ? 1 : 2;
      const next = {
        collapse,
        compact: !!actions && collapse === 2 && !fits(expanded - worktreeWidth - projectWidth),
      };
      // Solid's store compared values, so setting the same fit was a no-op. `useState` compares references, and this
      // runs from the observers that watch the header, so a fresh object on every pass would re-render the header,
      // mutate it, and feed its own observers again.
      setFit(current => current.collapse === next.collapse && current.compact === next.compact ? current : next);
    };
    const resize = new ResizeObserver(queueFit);
    const observe = () => {
      resize.disconnect();
      resize.observe(element);
      element.querySelectorAll(".session-header-location, .session-location-label, .session-header-title > *, .session-header-title-measure > span, .session-header-actions").forEach(element => resize.observe(element));
      fit();
    };

    // Header churn (conditional controls mounting, a switch reinserting the whole subtree) reports many mutation
    // batches in a row; a full fit costs several synchronous layout reads, so one coalesced pass per task is enough.
    let fitQueued = false;
    function queueFit() {
      if (fitQueued) return;
      fitQueued = true;
      queueMicrotask(() => {
        fitQueued = false;
        fit();
      });
    }
    let observeQueued = false;
    function queueObserve() {
      if (observeQueued) return;
      observeQueued = true;
      queueMicrotask(() => {
        observeQueued = false;
        observe();
      });
    }

    // Conditional controls and the rename field can mount without resizing the container itself.
    const mutation = new MutationObserver(queueObserve);
    mutation.observe(element, {
      childList: true,
      subtree: true
    });
    observe();
    return () => {
      resize.disconnect();
      mutation.disconnect();
    };
  }, []);
  return {
    ref: attach,
    collapse: fit.collapse,
    /** The title does not fit even with the location collapsed, so the actions show without their details. */
    compact: fit.compact,
  };
}