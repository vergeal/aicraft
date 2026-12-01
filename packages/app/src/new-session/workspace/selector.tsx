/** @jsxImportSource react */
import { createPortal } from "react-dom";
import { useEffect, useRef } from "react";
import { useState } from "react";
import { useResizeObserver } from "@aicraft/ui/react";
import { useResource } from "@aicraft/ui/use-resource";
import * as Popover from "@radix-ui/react-popover";
import { Icon } from "@aicraft/ui/icon";
import { Keybind } from "@aicraft/ui/keybind";
import { Tooltip } from "@aicraft/ui/tooltip";
import { Typeahead } from "@aicraft/ui/typeahead";
import { useLanguage } from "@/runtime/i18n/language";
import { useCommand } from "@/shell/commands/command";
import type { NewSessionWorkspaceController } from "./controller";
import "@/new-session/card.css"

export function NewSessionBranch(props: {
  workspace: NewSessionWorkspaceController;
  onDone: () => void;
}) {
  const language = useLanguage();
  const command = useCommand();

  const [state, setState] = useState({
    open: false,
    truncated: false
  });

  // An outside click closes the popover without handing focus back to the trigger.
  const outside = useRef(false);
  const trigger = useRef<HTMLButtonElement | null>(null);
  const labelRef = useRef<HTMLSpanElement | null>(null);
  const branch = props.workspace.bar.branch
  // Derived per render: the mode switches while the draft is open.
  const isCreating = props.workspace.selection.value === "create";

  // Fetch before opening and retain the result across closes, rather than showing a smaller loading panel.
  // The branches belong to the project root in both modes: choosing one is how a workspace gets created, so the
  // list has to be there before the draft switches.
  const [branches, branchActions] = useResource(props.workspace.project.root, async (directory) => ({
    directory,
    ...(await props.workspace.branches("").then((items) => ({
      items,
      failed: false
    }), () => ({
      items: [],
      failed: true
    })))
  }));

  const initial = () => {
    if (branches.state !== "ready" && branches.state !== "refreshing") return;
    const result = branches.latest;

    return result?.directory === props.workspace.project.root ? result : undefined;
  };

  const changeOpen = (open: boolean) => {
    setState((d) => ({ ...d, open }));

    // Revalidate on every open; the loaded list stays on screen meanwhile.
    if (open && initial()) branchActions.refetch();
  };

  command.register("new-session-branch", () => [{
    id: "session.branch.choose",
    title: language.t("command.session.branch.choose"),
    category: language.t("command.category.workspace"),
    keybind: "mod+alt+b",
    disabled: !branch,
    onSelect: source => {
      changeOpen(source === "palette" || !state.open);

      // Pending opens have no close-autofocus handler.
      if (!state.open && !initial()) props.onDone();
    }
  }]);
  useEffect(() => {
    if (!isCreating) setState((d) => ({ ...d, open: false }));
  }, [isCreating]);

  // Until content mounts, Kobalte has no dismissable layer to cancel a pending open.
  useEffect(() => {
    if (!state.open || initial()) return;

    const close = (event: Event) => {
      if (event.target instanceof Node && trigger.current?.contains(event.target)) return;
      setState((d) => ({ ...d, open: false }));
    };

    const onKeydown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setState((d) => ({ ...d, open: false }));
    };

    document.addEventListener("pointerdown", close, { capture: true });
    document.addEventListener("focusin", close);
    window.addEventListener("blur", close);
    window.addEventListener("keydown", onKeydown, { capture: true });

    return () => {
      document.removeEventListener("pointerdown", close, { capture: true });
      document.removeEventListener("focusin", close);
      window.removeEventListener("blur", close);
      window.removeEventListener("keydown", onKeydown, { capture: true });
    };
  }, [state.open, initial()]);

  const label = () => isCreating ? language.t("session.new.workspace.fromBranch", {
    branch: branch ?? ""
  }) : branch ?? "";

  // Measured after layout: the label ellipsizes, so its tooltip only repeats what the row cut off.
  useResizeObserver(() => [labelRef.current], () => {
    const element = labelRef.current;

    if (!element) return;
    setState((d) => ({ ...d, truncated: element.scrollWidth > element.clientWidth }));
  });

  if (!branch) return null;

  return <Tooltip placement="top" delayDuration={800} value={<div className="flex flex-col gap-1">
            <span className="flex items-center gap-2">
              {language.t("command.session.branch.choose")}
              {!!command.keybindParts("session.branch.choose").length && <Keybind keys={command.keybindParts("session.branch.choose")} variant="neutral" />}
            </span>
            {state.truncated && label()}
          </div>} disabled={false} className="flex min-w-0 max-w-[220px]" contentClass="max-w-[calc(100vw-32px)] break-all">
        <Popover.Root open={state.open} onOpenChange={changeOpen}>
          <Popover.Trigger ref={trigger} aria-busy={branches.loading} aria-description={language.t("command.session.branch.choose")} className="flex h-7 min-w-0 max-w-[min(220px,40vw)] items-center gap-1.5 rounded-full px-1.5 text-v2-text-text-muted transition-colors hover:bg-v2-overlay-simple-overlay-hover hover:text-v2-text-text-base focus-visible:bg-v2-overlay-simple-overlay-hover focus-visible:text-v2-text-text-base focus-visible:outline-none focus-visible:[box-shadow:inset_0_0_0_1px_var(--v2-border-border-focus)] data-[expanded]:bg-v2-overlay-simple-overlay-pressed data-[expanded]:text-v2-text-text-base">
            <Icon name="branch-out" size="normal" className="shrink-0 text-v2-icon-icon-muted" />
            <span ref={labelRef} dir="auto" className="min-w-0 truncate">
              {label()}
            </span>
            <Icon name="chevron-down" size="small" className="-ms-0.5 shrink-0 text-v2-icon-icon-muted" />
          </Popover.Trigger>
          {createPortal(initial() && <Popover.Content side="bottom" align="start" sideOffset={4} data-component="new-session-card" className="w-[min(243px,calc(100vw_-_32px))] overflow-hidden rounded-lg bg-v2-background-bg-layer-01 shadow-[var(--v2-elevation-floating)] focus:outline-none" onInteractOutside={() => { outside.current = true; }} onCloseAutoFocus={event => {
        // An outside click keeps focus where the user put it.
        if (event.defaultPrevented || outside.current) {
          outside.current = false;

          return;
        }

        event.preventDefault();
        props.onDone();
      }}>
                <Typeahead initial={initial()} placeholder={language.t("session.new.workspace.branch.search.placeholder")} emptyLabel={language.t("palette.empty")} retryLabel={language.t("common.retry")} source={async (query, signal) => {
          // An empty query is the opening list, which the panel already holds; refresh it so a branch created
          // elsewhere shows up without reopening.
          const items = await props.workspace.branches(query, signal);

          if (!query) branchActions.refetch();

          return items;
        }} match={(item, query) => item.toLowerCase().includes(query.toLowerCase())} delay={100} itemKey={(item) => item} selected={branch} onSelect={(item) => {
          // Picking a branch is how a workspace starts: choosing a worktree clears the pending
          // branch, so the draft moves to "create" first and takes the branch after it.
          if (!isCreating) props.workspace.selection.set("create");
          props.workspace.selection.branch(item);
          setState((d) => ({ ...d, open: false }));
        }}>
                  {(item) => <span dir="auto" className="min-w-0 truncate">
                      {item}
                    </span>}
                </Typeahead>
              </Popover.Content>, document.body)}
        </Popover.Root>
      </Tooltip>;
}
