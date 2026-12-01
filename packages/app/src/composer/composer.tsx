/** @jsxImportSource react */
import { clsx } from "clsx";
import { useEffect, useState, type ReactElement } from "react";
import { useMediaQuery } from "@aicraft/ui/use-media-query";

import { Button } from "@aicraft/ui/button";
import { Popover } from "@aicraft/ui/popover";
import { useDialog } from "@aicraft/ui/context/dialog";
import { Icon } from "@aicraft/ui/icon";
import { IconButton } from "@aicraft/ui/icon-button";
import { Keybind } from "@aicraft/ui/keybind";
import { Slash } from "@aicraft/ui/slash";
import { Tooltip } from "@aicraft/ui/tooltip";
import { ComposerEditor } from "./editor/editor";
import type { ComposerSelectControl } from "./editor/interaction";
import { ComposerVariantSlider } from "./editor/variant-slider";
import { ModelList, ModelSelectorDrawer } from "@/providers/models/select-dialog";
import { DialogSelectModelUnpaid } from "@/providers/models/unpaid";
import { formatKeybind, useCommand } from "@/shell/commands/command";
import { useLanguage } from "@/runtime/i18n/language";
import { useWorkspaceLocation } from "@/workspaces/location";
import type { ComposerModel } from "./model";
import type { ComposerModelLabel } from "./model-label";
import "./model-card.css"
import "./overlay.css"
export function Composer(props: {
  className?: string;
  model: ComposerModel;
  borderUnderlay?: boolean;
  readOnly?: boolean;
  suggestionBoundary?: () => HTMLElement | undefined;
  /** Drawn above the editor inside the card: the empty state keeps its project and branch context in the frame. */
  context?: ReactElement;
}) {
  const dialog = useDialog();
  const command = useCommand();
  const language = useLanguage();
  // Read here rather than in the dialog: the dialog stack renders above the session providers, so a dialog opened from
  // this composer only sees what it is handed.
  const location = useWorkspaceLocation();
  const modelName = () => {
    const preview = props.model.model.preview;
    if (preview) return preview.model;
    const selection = props.model.model.selection;
    const model = selection.current;
    if (model) return model.name;
    const key = selection.key;
    if (key) return language.t("dialog.model.unavailable", {
      model: key.modelID
    });
    return language.t("dialog.model.select.title");
  };
  const modelLabel = () => {
    const preview = props.model.model.preview;
    const label = preview ? preview.label : props.model.model.label;
    if (label) return label;
    return {
      provider: preview ? preview.provider : props.model.model.providerName,
      model: modelName()
    };
  };
  return <div data-ui="composer" className="flex flex-col">
      {props.context && <div data-slot="composer-context" className="shrink-0">
          {props.context}
        </div>}
      <ComposerEditor controller={props.model} borderUnderlay={props.borderUnderlay} readOnly={props.readOnly} className={props.className} modelControlsVisible={!props.model.model.loading || !!props.model.model.preview} attachKeybind={command.keybindParts("file.attach")} attachShortcut={command.keybind("file.attach")} exitShellKeybind={[formatKeybind("esc", language.t)]} suggestionBoundary={props.suggestionBoundary} modelControl={variant => <ComposerModelControl loading={props.model.model.loading} preview={!!props.model.model.preview} paid={props.model.model.paid} title={language.t("command.model.choose")} variantTitle={language.t("ui.promptInput.chooseVariant")} keybind={command.keybindParts("model.choose")} model={props.model.model.selection} label={modelLabel()} variant={variant} onClose={props.model.restoreFocus} onUnpaidClick={() => dialog.show(() => <DialogSelectModelUnpaid model={props.model.model.selection} directory={location().directory} />)} />} />
    </div>;
}
function ComposerModelControl(props: {
  loading: boolean;
  preview: boolean;
  paid: boolean;
  title: string;
  variantTitle: string;
  keybind: string[];
  model: ComposerModel["model"]["selection"];
  label: ComposerModelLabel;
  variant?: ComposerSelectControl;
  onClose: () => void;
  onUnpaidClick: () => void;
}) {
  // A preview paints the chip in its resting state, and the loaded names replace it in place.
  const shouldAnimate = props.loading && !props.preview
  const mobile = useMediaQuery("(max-width: 767px)");
  const language = useLanguage();
  const [store, setStore] = useState<{
    open: boolean;
    page: "main" | "models";
  }>({
    open: false,
    page: "main",
  });
  // The card's own state: whether it is open, and which of its two pages it shows.
  const mutate = (recipe: (draft: typeof store) => void) =>
    setStore((current) => {
      const draft = { ...current }
      recipe(draft)
      return draft
    });
  const hasVariant = () => !!props.variant && props.variant.options().length > 1;
  // A model without effort options has nothing to show on a first page, so the card opens straight on the list.
  const list = () => !hasVariant() || store.page === "models";
  const reveal = () => {
    if (!props.paid) return props.onUnpaidClick();
    mutate((d) => {
      d.open = true;
      d.page = hasVariant() ? "main" : "models";
    });
  };

  // A previewed chip is visible before the catalog loads, so a click on it opens the card once loading finishes.
  const [deferred, setDeferred] = useState(false);
  useEffect(() => {
    if (props.loading || !deferred) return;
    setDeferred(false);
    reveal();
  }, [deferred]);
  const variantLabel = () => {
    const control = props.variant;
    if (!control || !hasVariant()) return;
    const option = control.options().find(item => item.id === control.current());
    return option?.label ?? control.current();
  };
  const content = () => <>
      <span className="flex min-w-0 whitespace-nowrap leading-4">
        {props.label.provider && <>
            <bdi className="min-w-0 shrink-[2] truncate text-v2-text-text-faint">{props.label.provider}</bdi>
            <Slash />
            <span className="sr-only">{" / "}</span>
          </>}
        <bdi className="min-w-0 truncate">{props.label.model}</bdi>
      </span>
      <span className="-ml-0.5 -mr-1 flex shrink-0">
        <Icon name="chevron-down" />
      </span>
    </>;
  return (!props.loading || props.preview) && <Tooltip inactive={mobile} placement="top" value={<>
            {props.title}
            <Keybind keys={props.keybind} variant="neutral" />
          </>}>
        {/* While loading, the drawer would open on a catalog that isn't there yet, so the inert chip stands in. */}
        {mobile && !props.loading ? <ModelSelectorDrawer model={props.model} trigger={triggerProps => <Button {...triggerProps} variant="ghost-muted" size="normal" style={{
      height: "28px"
    }} className={clsx("me-1.5 min-w-0 max-w-[calc(100cqw-140px)] justify-start ![font-weight: 400]", {
      "animate-in fade-in": shouldAnimate,
    })} data-action="composer-model" data-control-type="drawer">
                {content()}
              </Button>} onClose={props.onClose} /> : <Popover open={store.open} onOpenChange={next => {
      if (!next)
        return mutate((d) => {
          d.open = false;
        });
      if (props.loading) return setDeferred(true);
      reveal();
    }} placement="top-start" gutter={6} triggerAs={Button} trigger={content()} triggerProps={{
      class: `me-1.5 min-w-0 max-w-[calc(100cqw-140px)] justify-start ![font-weight: 400] ${shouldAnimate ? "animate-in fade-in" : ""}`,
      style: {
        height: "28px"
      },
      variant: "ghost-muted",
      size: "normal",
      "data-action": "composer-model",
      "data-control-type": "popover",
      "aria-label": props.title,
      onMouseDown: (event) => event.preventDefault()
    }}>
            {/* The card resizes with its search; the height transition matches the branch card's list. */}
            <div className="overflow-hidden transition-[height] duration-[200ms] ease-[cubic-bezier(0.645,0.045,0.355,1)] motion-reduce:transition-none">
              <div
                ref={(element) => {
                  if (!element) return
                  // The card follows its content height; the wrapper reserves that height for the transition.
                  const observer = new ResizeObserver((entries) => {
                    const height = entries[0]?.borderBoxSize[0]?.blockSize
                    if (height !== undefined) element.parentElement?.style.setProperty("height", `${height}px`)
                  })
                  observer.observe(element)
                }}
              >
                <div data-slot="composer-model-panel" className={clsx("flex w-[264px] flex-col", {
            "gap-3 p-3": !list(),
          })}>
                  {list() ? <>
                      <div className="flex h-8 shrink-0 items-center gap-1 px-1.5">
                        {hasVariant() && <IconButton size="small" variant="ghost-muted" className="size-6 shrink-0" icon={<Icon name="chevron-left" />} aria-label={language.t("common.goBack")} onMouseDown={(event) => event.preventDefault()} onClick={() => mutate((d) => {
                  d.page = "main";
                })} />}
                        <span className="min-w-0 flex-1 truncate text-[13px] leading-5 text-v2-text-text-muted">
                          {props.title}
                        </span>
                      </div>
                      <ModelList model={props.model} open={store.open && list()} onSelect={() => {
                mutate((d) => {
                  d.open = false;
                });
                props.onClose();
              }} />
                    </> : <>
                      {hasVariant() && <span className="text-center text-[13px] font-[530] capitalize leading-5 text-v2-text-text-accent">
                          {variantLabel()}
                        </span>}
                      <button type="button" data-slot="composer-model-row" className="flex h-7 w-full items-center gap-2 rounded-full px-1.5 text-[13px] leading-5 transition-colors hover:bg-v2-overlay-simple-overlay-hover focus-visible:outline-none" onClick={() => mutate((d) => {
                d.page = "models";
              })}>
                        {/* Mirrors the chevron's width so the label centers in the button itself, not in the space left of
                             the arrow. Without it the label sits 11px left of centre. */}
                        <span aria-hidden="true" className="w-3.5 shrink-0" />
                        <span className="flex min-w-0 flex-1 items-center justify-center">
                          {props.label.provider && <>
                              <span className="shrink-0 text-v2-text-text-faint">{props.label.provider}</span>
                              <Slash />
                            </>}
                          <span className="min-w-0 truncate text-v2-text-text-base">{props.label.model}</span>
                        </span>
                        <Icon name="chevron-right" size="small" className="shrink-0 text-v2-icon-icon-muted" />
                      </button>
                      {hasVariant() && props.variant && <ComposerVariantSlider control={props.variant} label={props.variantTitle} />}
                    </>}
                </div>
              </div>
            </div>
          </Popover>}
      </Tooltip>;
}