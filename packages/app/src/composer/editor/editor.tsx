/** @jsxImportSource react */
import { createPortal } from "react-dom";
import { clsx } from "clsx";
import { Suspense, lazy, useCallback, useEffect, useId, useRef, useState, type CSSProperties, type ReactElement } from "react";
import { useResizeObserver } from "@aicraft/ui/react";
import { useMediaQuery } from "@aicraft/ui/use-media-query";
import { useResource } from "@aicraft/ui/use-resource";

import { FileIcon } from "@aicraft/ui/file-icon";
import { Icon } from "@aicraft/ui/icon";
import { IconButton } from "@aicraft/ui/icon-button";
import { Loader } from "@aicraft/ui/loader";
import { ProviderModelIcon } from "@/providers/models/provider-group";
import { useI18n } from "@aicraft/ui/context/i18n";
import { Button } from "@aicraft/ui/button";
import { Keybind } from "@aicraft/ui/keybind";
import { Menu } from "@aicraft/ui/menu";
import { MenuScroll } from "@aicraft/ui/menu-scroll";
import { SelectionIndicator } from "@aicraft/ui/selection-indicator";
import { Tooltip } from "@aicraft/ui/tooltip";
import { ProgressCircle } from "@aicraft/ui/progress-circle";
import type { Upload } from "../attachments/uploads";
import { CommentCard, commentCardTarget, quoteTooltip } from "@aicraft/session-ui/comment-card";
import { typeLabel } from "@aicraft/session-ui/message-file";
import { Skill } from "@aicraft/schema/skill";
import type { ComposerAgentPart, ComposerAttachment, ComposerComment, ComposerFilePart, ComposerOption, ComposerPrompt, ComposerSkillPart, ComposerSuggestion } from "../types";
import type { ComposerEditorModel, ComposerSelectControl } from "./interaction";
import { isAttachment } from "../prompt-parts";
import { QuoteCommentEditor } from "./quote-comment";
import { createCodeDecoration } from "./code-decoration";
import { openFence } from "./fence";
import "../../shell/palette-menu.css"
import "../attachments/attachments.css"
import "../overlay.css"
import "./editor.css"
import "@/shell/palette-menu.css"

// Only the platform's own command modifier reaches the alternate delivery: Cmd on macOS, Ctrl elsewhere.
const IS_MAC = typeof navigator !== "undefined" && /(Mac|iPod|iPhone|iPad)/.test(navigator.platform);

/**
 * The debug reasoning-replay toggle is hidden for now: replaying every turn's thinking multiples the
 * request size (measured at 26.8x over 50 turns), so it stays a hidden experiment rather than a control
 * anyone can flip by accident. The view wiring and the runner behind it are intact — set this to true to
 * bring the button back.
 */
const SHOW_REASONING_REPLAY = false;

const MobilePanelDrawer = lazy(async () => {
  const {
    MobilePanelDrawer
  } = await import("@/shell/mobile-panel-drawer");

  return {
    default: MobilePanelDrawer
  };
});

type ComposerMode = "normal" | "shell";

const COMPOSER_SUGGESTION_MAX_HEIGHT = 320;

const COMPOSER_SUGGESTION_ROW_HEIGHT = 30;

const COMPOSER_SUGGESTION_ROW_PEEK = 0;

const COMPOSER_SUGGESTION_TOP_PADDING = 4;

const COMPOSER_SUGGESTION_SEARCH_HEIGHT = 30;

const COMPOSER_SUGGESTION_CONTEXT_RESERVE = 80;

export type ComposerEditorProps = {
  controller: ComposerEditorModel;
  disabled?: boolean;
  readOnly?: boolean;
  borderUnderlay?: boolean;
  className?: string;
  /** Rendered with the variant control, so the model chip can show and change the effort too. */
  modelControl?: (variant: ComposerSelectControl | undefined) => ReactElement;
  modelControlsVisible?: boolean;
  attachKeybind?: string[];
  attachShortcut?: string;
  exitShellKeybind?: string[];
  suggestionBoundary?: () => HTMLElement | undefined;
};

export function ComposerEditor(props: ComposerEditorProps) {
  const i18n = useI18n();
  const state = props.controller.state;
  const view = props.controller.view;
  const suggestionsID = useId();
  // Every local is rebuilt on each render, so the elements and the observers' subscriptions live in refs.
  const composer = useRef<HTMLFormElement | null>(null);
  const content = useRef<HTMLDivElement | null>(null);
  const editor = useRef<HTMLDivElement | null>(null);
  const viewport = useRef<HTMLDivElement | null>(null);
  const controlsViewport = useRef<HTMLDivElement | null>(null);
  const controlsContent = useRef<HTMLDivElement | null>(null);
  const decoration = useRef<ReturnType<typeof createCodeDecoration> | undefined>(undefined);
  // The element `decoration` was built for. A callback ref keeps its identity across renders, so React only calls it
  // when the node really changes; an inline one is detached and reattached on every render, which rebuilt the
  // decoration each time an ancestor re-rendered.
  const decoratedElement = useRef<HTMLDivElement | null>(null);
  const controllerRef = useRef(props.controller);
  controllerRef.current = props.controller;

  const attachEditor = useCallback((element: HTMLDivElement | null) => {
    editor.current = element;

    if (element) controllerRef.current.setEditor(element);

    if (decoratedElement.current === element) return;
    decoration.current?.dispose();
    decoration.current = undefined;
    decoratedElement.current = element;

    if (!element) return;
    decoration.current = createCodeDecoration(element);
  }, []);

  // The controller is rebuilt on every render, so the callback ref only ever ran for the first one and the guard
  // above kept it from handing the element to later controllers. Those are the ones the event handlers close over,
  // so attachment capture, paste and focus restore all saw no editor. Bind each new controller to the mounted node.
  useEffect(() => {
    if (editor.current) props.controller.setEditor(editor.current);
  }, [props.controller]);

  const [overflow, setOverflow] = useState({ start: false, end: false });
  const [historyHeight, setHistoryHeight] = useState<number | undefined>(undefined);
  // The placeholder follows what the editor visibly holds, not just the synced draft: an IME's
  // uncommitted text is visible before it reaches the controller, and a hint must not sit under it.
  const [empty, setEmpty] = useState(true);
  const mobile = useMediaQuery("(max-width: 767px)");
  // Phones and tablets, whatever their width: a narrow desktop window keeps the desktop composer.
  const touch = useMediaQuery("(hover: none) and (pointer: coarse)");
  // The shell's slot at the bottom of the screen; without one (a story), the touch bar stays under the composer.
  const [dock, setDock] = useState<HTMLElement | undefined>(undefined);
  useEffect(() => setDock(document.querySelector<HTMLElement>('[data-slot="composer-touch-bar-mount"]') ?? undefined), []);
  useEffect(() => () => decoration.current?.dispose(), []);
  useEffect(() => {
    if (state.popover.type !== "history") setHistoryHeight(undefined);
  }, [state.popover.type]);

  // The bottom fade shrinks with the remaining scroll so the last line ends clear of it.
  const [fadeBottom, setFadeBottom] = useState(0);
  // The top fade only exists once text has scrolled under the edge: a resting draft must not sit behind a gradient.
  const [fadeTop, setFadeTop] = useState(0);

  const updateScroll = () => {
    const scroller = historyHeight !== undefined ? content.current : viewport.current;

    if (!scroller) return;
    setFadeBottom(Math.min(16, Math.max(0, scroller.scrollHeight - scroller.clientHeight - scroller.scrollTop)));
    setFadeTop(scroller.scrollTop > 1 ? 16 : 0);
  };

  useEffect(() => {
    const preview = historyHeight !== undefined;

    if (preview) props.controller.parts();

    // Show the beginning of each prompt; attachments remain accessible above it in the same viewport.
    const frame = requestAnimationFrame(() => {
      const editorElement = editor.current;
      const contentElement = content.current;

      if (preview && contentElement && editorElement) contentElement.scrollTop += editorElement.getBoundingClientRect().top - contentElement.getBoundingClientRect().top;
      updateScroll();
    });

    return () => cancelAnimationFrame(frame);
  }, [historyHeight]);

  const updateOverflow = () => {
    const viewportElement = controlsViewport.current;
    const contentElement = controlsContent.current;

    if (!viewportElement || !contentElement) return;
    const offset = Math.abs(viewportElement.scrollLeft);

    const next = {
      start: offset > 1,
      end: viewportElement.scrollWidth - viewportElement.clientWidth - offset > 1
    };

    // 每次 ResizeObserver 回调都造新对象会让 React 认为状态变了，动画期间每帧重渲染一次；值相同就复用旧对象。
    setOverflow((current) => (current.start === next.start && current.end === next.end ? current : next));
  };

  useEffect(() => {
    const viewportElement = controlsViewport.current;
    const contentElement = controlsContent.current;

    if (!viewportElement || !contentElement) return;
    const observer = new ResizeObserver(updateOverflow);
    observer.observe(viewportElement);
    observer.observe(contentElement);
    updateOverflow();

    // Typing and width changes both resize the editor, so it is the only element that needs watching. The content
    // box also grows for attachments and a history preview, and both make the card more than one line tall.
    const markLineCount = () => {
      const editorElement = editor.current;
      const contentBox = content.current;

      if (!editorElement || !contentBox) return;
      const style = getComputedStyle(editorElement);
      const singleLine = parseFloat(style.lineHeight) + parseFloat(style.paddingTop) + parseFloat(style.paddingBottom);
      const lines = contentBox.scrollHeight <= singleLine + 1 ? "single" : "multi";

      if (editorElement.dataset.lines !== lines) editorElement.dataset.lines = lines;
    };

    const scrollObserver = new ResizeObserver(() => {
      updateScroll();
      markLineCount();
    });

    scrollObserver.observe(viewportElement);

    if (editor.current) scrollObserver.observe(editor.current);

    if (content.current) scrollObserver.observe(content.current);
    markLineCount();

    return () => {
      observer.disconnect();
      scrollObserver.disconnect();
    };
  }, []);
  const localInput = useRef(false);
  const caretFrame = useRef<number | undefined>(undefined);

  // Keep the caret inside the composer's own scroll viewport. Typing a long fenced block would otherwise
  // push the caret below the fold, because nothing scrolled the editor after the line grew.
  const keepCaretInView = () => {
    if (caretFrame.current !== undefined) return;
    caretFrame.current = requestAnimationFrame(() => {
      caretFrame.current = undefined;
      const editorElement = editor.current;
      const viewportElement = viewport.current;

      if (!editorElement || !viewportElement) return;
      const selection = window.getSelection();

      if (!selection?.rangeCount || selection.isCollapsed) return;
      const range = selection.getRangeAt(0);

      if (!editorElement.contains(range.startContainer)) return;
      const caret = range.getBoundingClientRect();

      if (!caret.height) return;
      const bounds = viewportElement.getBoundingClientRect();

      // Both branches match the viewport's 16px scroll-padding, which keeps the caret clear of the fades.
      if (caret.bottom > bounds.bottom - 16) viewportElement.scrollTop += caret.bottom - bounds.bottom + 16;

      if (caret.top < bounds.top + 16) viewportElement.scrollTop += caret.top - bounds.top - 16;
    });
  };

  const updateCursor = () => {
    const editorElement = editor.current;

    if (!editorElement || !window.getSelection()?.isCollapsed) return;
    props.controller.onCursor(composerCursor(editorElement));
    keepCaretInView();
  };

  // The editor's DOM is the source while typing, so the store only mirrors it. `localInput` tells the
  // effect that reads the parts not to re-render text the browser just produced.
  const sync = (element: HTMLDivElement, cursor: number) => {
    // Zero-width spaces keep an empty line under a fenced block addressable; they never belong in the draft.
    const prompt = parseComposerEditor(element).map(part => ({
      ...part,
      content: part.content.replaceAll("\u200B", "")
    }));

    const attachments = props.controller.parts().filter(isAttachment);
    localInput.current = true;
    props.controller.onInput(prompt.map(part => part.content).join(""), [...prompt, ...attachments], cursor);
  };

  const buttons = {
    opacity: state.mode === "normal" ? 1 : 0,
    pointerEvents: state.mode === "normal" ? "auto" as const : "none" as const,
    transition: "opacity 200ms ease"
  };

  // The draft store is a plain snapshot, so nothing subscribes to it: this runs after every render and compares
  // against what is already in the DOM. Re-rendering unchanged parts would move the caret on every unrelated render.
  const renderedParts = useRef<string | undefined>(undefined);
  useEffect(() => {
    const editorElement = editor.current;

    if (!editorElement) return;

    if (localInput.current) {
      localInput.current = false;
      renderedParts.current = partsSignature(props.controller.parts());

      return;
    }

    const parts = props.controller.parts();
    const signature = partsSignature(parts);

    if (signature === renderedParts.current) return;
    renderedParts.current = signature;
    renderComposerEditor(editorElement, parts);
    setEmpty(!editorElement.textContent);
  });

  // Kept out of JSX: an inline ternary prop compiles to a memo created on every read, and the popover reads
  // search from a ResizeObserver callback, where that memo has no owner and is never disposed.
  // The debug reasoning-replay toggle; hidden unless its build flag is on.
  const replay = SHOW_REASONING_REPLAY ? view.reasoningReplay : undefined;

  const search = () => {
    if (state.popover.type !== "history" && state.popover.type !== "command-menu") return;

    return {
      value: state.popover.query,
      label: i18n.t(state.popover.type === "history" ? "ui.promptInput.history" : "ui.promptInput.commands"),
      placeholder: state.popover.type === "history" ? i18n.t("ui.promptInput.history.search") : "/",
      onValueChange: props.controller.setQuery,
      onKeyDown: (event: KeyboardEvent) => {
        props.controller.onKeyDown(event)
      }
    };
  };

  return <div className={`relative size-full flex flex-col gap-0 ${props.className ?? ""}`}>
      <input ref={props.controller.setFileInput} type="file" multiple className="hidden" onChange={event => {
      const list = event.currentTarget.files;

      if (list) props.controller.addAttachments(Array.from(list));
      event.currentTarget.value = "";
    }} />
      {!view.draftOnly && state.popover.type !== "closed" && <ComposerEditorPopover id={suggestionsID} emptyLabel={i18n.t("ui.promptInput.noMatchingItems")} items={props.controller.suggestions()} boundary={props.suggestionBoundary} activeID={state.popover.activeID} search={search()} history={state.popover.type === "history" ? state.mode : undefined} onClose={() => props.controller.dispatch({
      type: "popover.close"
    })} onActiveChange={item => props.controller.dispatch({
      type: "popover.active",
      id: item.id
    })} onSelect={item => props.controller.dispatch({
      type: "popover.select",
      item
    })} />}
      <form
        ref={composer}
        data-component="composer"
        data-dock-border-underlay={props.borderUnderlay ? "true" : undefined}
        className={clsx("group/composer relative w-full overflow-clip", {
          "flex flex-col": historyHeight !== undefined,
        })}
        style={{
          height: historyHeight === undefined ? undefined : `${historyHeight}px`,
        }}
        onSubmit={(event) => {
      event.preventDefault();

      if (!props.disabled) props.controller.submit();
    }} onDragEnter={props.controller.onDragEnter} onDragOver={props.controller.onDragOver} onDrop={props.controller.onDrop}>
        <div ref={content} data-slot="composer-content" data-history-preview={historyHeight !== undefined ? "" : undefined} data-scrollable className={clsx("min-h-0", {
        "flex-1 overflow-y-auto no-scrollbar": historyHeight !== undefined
      })} style={
        // SAFETY: CSSProperties declares no custom properties; these two are the fade offsets the stylesheet reads,
        // and both values are strings.
        {
          "--composer-fade-bottom": `${fadeBottom}px`,
          "--composer-fade-top": `${fadeTop}px`,
        } as CSSProperties
      } onScroll={updateScroll}>
          {/* Nothing is measured or written here: the card is exactly as tall as the draft it holds, so the text
              and the card cannot end up a frame apart. A height written from JS always trails the content it was
              measured from — measured in the layout pass that already moved, then tweened toward a value the
              content has left behind — which is what makes a new line read as the text jumping up while the card
              catches up, and makes the answers above flicker as the viewport is resized frame after frame.
              Motion therefore belongs to whatever changes size: the attachment strip opens and closes on the
              200ms curve the branch card's list uses (docs/standard/design/13-motion.md §11, editor.css) and the
              card follows it inside the same layout. Bottom-anchored and clipped, so an over-long draft pushes
              earlier lines out of the clip instead of swallowing the line being typed. */}
          <div data-slot="composer-text" className="flex flex-col justify-end overflow-hidden">
            {state.mode === "normal" && <ComposerAttachments attachments={props.controller.attachments()} uploads={props.controller.uploads()} comments={props.controller.comments()} files={props.controller.files()} activeCommentID={state.activeContextID} removeLabel={i18n.t("ui.promptInput.removeAttachment")} onAttachmentClick={props.controller.openAttachment} preview={props.controller.previewAttachment} onAttachmentRemove={attachment => props.controller.removeAttachment(attachment.id)} onUploadCancel={upload => {
            // The cancel button unmounts with the upload, so hand focus back to the editor before it goes.
            props.controller.restoreFocus();
            props.controller.cancelUpload(upload.id);
          }} onCommentClick={comment => props.controller.toggleContext(comment.key)} onCommentRemove={comment => props.controller.removeContext(comment.key)} onFileRemove={file => props.controller.removeContext(file.key)} editingQuote={props.controller.editingQuote()} quoteAnchor={props.controller.quoteAnchor()} onQuoteFocus={props.controller.focusQuotePrompt} onEditQuote={props.controller.editQuote} onQuoteComment={(quote, comment) => props.controller.commentQuote(quote.key, comment)} quoteSubmit={view.submit.quote} searchPaths={props.controller.searchPaths} />}

            <div data-component="composer-scroll" data-scrollable className={clsx("relative overflow-y-auto", {
            "max-h-[var(--composer-text-max-height)]": historyHeight === undefined
          })} onScroll={updateScroll} ref={viewport}>
              <div
                ref={attachEditor}
                data-component="composer-editor" data-lines="single" role="textbox" aria-multiline="true" aria-label={i18n.t("ui.promptInput.label")} aria-controls={state.popover.type === "closed" ? undefined : suggestionsID} aria-expanded={state.popover.type !== "closed"} aria-autocomplete="list" aria-activedescendant={state.popover.type !== "closed" && state.popover.activeID ? `${suggestionsID}-${state.popover.activeID}` : undefined} dir={state.mode === "normal" ? "auto" : "ltr"} contentEditable={!props.disabled && !props.readOnly} autoCapitalize={state.mode === "normal" ? "sentences" : "off"} autoCorrect={state.mode === "normal" ? "on" : "off"} enterKeyHint={touch ? "enter" : undefined} spellCheck={state.mode === "normal"}
            className={clsx("relative z-10 block w-full whitespace-pre-wrap bg-transparent ps-5 pe-[var(--composer-scroll-end)] pt-2.5 pb-1 text-[15px] font-[400] leading-[22px] text-v2-text-text-base focus:outline-none [&_[data-mention=file]]:text-syntax-property [&_[data-mention=agent]]:text-syntax-type [&_[data-mention=reference]]:text-syntax-primitive [&_[data-mention=skill]]:text-syntax-constant", {
              "font-mono! tracking-[-0.04px]": state.mode === "shell",
              "opacity-50": props.disabled
            })} style={{
              unicodeBidi: state.mode === "normal" ? "plaintext" : undefined,
              textAlign: "start"
            }} onInput={event => {
              const element = event.currentTarget;
              setEmpty(!element.textContent);

              if (event.nativeEvent instanceof InputEvent && event.nativeEvent.isComposing) return;
              sync(element, composerCursor(element));
              keepCaretInView();
            }}
            // An IME reports its committed text in an input event that still carries `isComposing`, so the
            // draft would keep whatever preceded the composition: the placeholder stays over the typed
            // text and a send only carries the part typed before the IME started.
            onCompositionEnd={event => {
              const element = event.currentTarget;
              sync(element, composerCursor(element));
            }} onKeyDown={event => {
              // A touch keyboard's Return only ever adds a line, even over suggestions; the touch bar sends. iOS
              // also reports Shift on Return whenever autocapitalization arms it, which used to flip Return
              // between sending and a newline. Only a hardware keyboard (an iPad's) has Cmd or Ctrl, and
              // Cmd+Return sends there.
              if (touch && event.key === "Enter" && !event.metaKey && !event.ctrlKey) return;

              // Capture the opening footprint before the controller applies its first history preview.
              const height = state.popover.type === "closed" && event.shiftKey && event.key === "ArrowUp" ? composer.current?.getBoundingClientRect().height : undefined;

              if (!view.draftOnly && props.controller.onKeyDown(event.nativeEvent)) {
                if (height !== undefined && state.popover.type === "history") setHistoryHeight(height);

                return;
              }

              // Cmd on macOS, Ctrl elsewhere: no other modifier may switch to the alternate delivery.
              const mod = IS_MAC ? event.metaKey : event.ctrlKey;

              if (mod && event.key === "ArrowUp" && !event.shiftKey && !event.altKey) {
                if (view.submit.queue?.editFirst()) event.preventDefault();

                return;
              }

              // Committing a fence line is when a lone opening run becomes a whole block: expanding on the
              // third tick swallowed a language tag and split a longer nested run.
              if (event.key === "Enter" && event.shiftKey && !event.nativeEvent.isComposing && event.keyCode !== 229) {
                const completed = completeCodeFence(event.currentTarget);

                if (completed !== undefined) {
                  event.preventDefault();
                  sync(event.currentTarget, completed);
                  keepCaretInView();
                }

                return;
              }

              // Safari delivers the Enter that confirms an IME candidate after compositionend, so only its
              // keyCode 229 shows it belongs to the composition.
              if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing && event.keyCode !== 229) {
                event.preventDefault();

                if (event.repeat) return;
                // On touch, Cmd+Return is the touch bar's primary action, since plain Return cannot send.
                props.controller.submit(mod && !event.altKey && !touch ? {
                  alternate: true
                } : undefined);
              }
            }}
            // The editor holds one flat run of text, mentions and <br>s. A touch keyboard's Return arrives as a
            // paragraph, which would wrap the next line in a <div> the parser joins without a newline; replace it
            // with the line break Shift+Enter inserts. Only beforeinput is cancelled, so iOS still applies its
            // autocorrection and capitalization around the Return.
            onBeforeInput={event => {
              if (event.nativeEvent.inputType !== "insertParagraph") return;
              const element = event.currentTarget;
              const completed = completeCodeFence(element);
              event.preventDefault();

              // The expansion wrote its own line break, so adding one here would leave a blank line.
              if (completed !== undefined) {
                sync(element, completed);
                keepCaretInView();

                return;
              }

              document.execCommand("insertLineBreak");
            }} onKeyUp={updateCursor} onPointerUp={updateCursor} onPaste={event => {
              props.controller.onPaste(event);
              // Programmatic multiline insertion does not reliably reveal the caret.
              requestAnimationFrame(() => {
                const editorElement = editor.current;
                const viewportElement = viewport.current;
                const selection = window.getSelection();

                if (!editorElement || !viewportElement || !selection?.isCollapsed || !selection.rangeCount) return;

                if (!editorElement.contains(selection.anchorNode)) return;
                const caret = selection.getRangeAt(0).getBoundingClientRect();

                if (!caret.height) return;
                const bounds = viewportElement.getBoundingClientRect();

                // Matches the viewport's 16px scroll-padding, which keeps the caret clear of the fades.
                if (caret.bottom > bounds.bottom - 16) viewportElement.scrollTop += caret.bottom - bounds.bottom + 16;

                if (caret.top < bounds.top + 16) viewportElement.scrollTop += caret.top - bounds.top - 16;
              });
            }} onFocus={() => props.controller.dispatch({
              type: "focus.editor"
            })} />
              {empty && <div data-slot="composer-placeholder" dir={state.mode === "normal" ? "auto" : "ltr"} className={clsx("pointer-events-none absolute inset-x-0 top-0 ps-5 pe-[var(--composer-scroll-end)] pt-2.5 text-[15px] font-[400] leading-[22px] text-v2-text-text-muted", {
              "font-mono! tracking-[-0.04px]": state.mode === "shell"
            })} style={{
              unicodeBidi: state.mode === "normal" ? "plaintext" : undefined,
              textAlign: "start"
            }}>
                  {view.placeholder?.() ?? (state.mode === "shell" ? i18n.t("ui.promptInput.placeholder.shell") : i18n.t("ui.promptInput.placeholder.normal", {
                slash: "/",
                at: "@"
              }))}
                </div>}
            </div>
          </div>
        </div>

        <div data-slot="composer-toolbar" className={clsx("flex h-[44px] shrink-0 items-center px-[13px] pb-0.5", {
        hidden: touch && state.mode === "shell"
      })}>
          {!touch && <div className="flex shrink-0 items-center" aria-hidden={state.mode === "shell"} inert={state.mode === "shell" ? true : undefined} style={buttons}>
              <ComposerEditorAddMenu disabled={view.draftOnly || state.mode === "shell"} title={i18n.t("ui.promptInput.add")} keybind={props.attachKeybind ?? ["Mod", "U"]} attachLabel={i18n.t("ui.promptInput.attachments")} attachShortcut={props.attachShortcut ?? "Mod+U"} commandsLabel={i18n.t("ui.promptInput.commands")} contextLabel={i18n.t("ui.promptInput.context")} shellLabel={i18n.t("ui.promptInput.shell")} onAttach={props.controller.attach} onCommands={props.controller.openCommands} onContext={props.controller.openContext} onShell={props.controller.openShell} />
            </div>}
          <div ref={controlsViewport} data-slot="composer-controls" data-overflow-start={overflow.start} data-overflow-end={overflow.end} className={clsx("h-full min-w-0 flex-1 overflow-x-auto overscroll-x-contain no-scrollbar", {
          "ms-1 me-3": !touch
        })} onScroll={updateOverflow}
        // Chromium leaves a partly visible control where it is when it takes focus, cut off by the edge.
        onFocus={() => document.activeElement?.scrollIntoView({
          block: "nearest",
          inline: "nearest"
        })} aria-hidden={state.mode === "shell"} inert={state.mode === "shell" ? true : undefined} style={buttons}>
            <div ref={controlsContent} className="flex h-full w-max min-w-full items-center gap-0.5">
              {view.agent && <ComposerEditorConfiguredSelect fitMenuToOptions title={i18n.t("ui.promptInput.chooseAgent")} keybind={["Mod", "."]} control={view.agent} />}
              {/* The model chip owns the variant on desktop; touch layouts get the slider here. */}
              {mobile && view.variant && view.variant.options().length > 1 && <ComposerEditorConfiguredSelect mobileDrawer title={i18n.t("ui.promptInput.chooseVariant")} keybind={["Shift", "Mod", "D"]} control={view.variant} />}
            </div>
          </div>
          {!touch && <div data-slot="composer-actions" className="flex shrink-0 items-center">
              {replay && <Tooltip value={i18n.t("ui.promptInput.replayReasoning")} placement="top">
                    <IconButton data-action="composer-replay-reasoning" aria-pressed={replay.on()} aria-label={i18n.t("ui.promptInput.replayReasoning")} className="me-1" icon={<Icon name="outline-brain" />} onClick={() => replay.toggle()} />
                  </Tooltip>}
              {(props.modelControlsVisible ?? true) && props.modelControl?.(view.variant)}
              {state.mode === "shell" && <Button data-action="composer-exit-shell" type="button" variant="ghost-faint" size="small" className="me-3 gap-1.5 px-1.5" onClick={() => {
            props.controller.dispatch({
              type: "mode.normal"
            });
            props.controller.restoreFocus();
          }}>
                  {i18n.t("ui.promptInput.exitShell")}
                  <span className="hidden sm:block">
                    <Keybind keys={props.exitShellKeybind ?? ["ESC"]} variant="neutral" />
                  </span>
                </Button>}
              <ComposerEditorSubmitButton mode={state.mode} stopping={view.submit.stopping()} busy={view.submit.busy?.() ?? false} disabled={!props.controller.canSubmit()} sendLabel={i18n.t("ui.promptInput.send")} stopLabel={i18n.t("ui.promptInput.stop")} onSubmit={() => props.controller.submit()} onStop={props.controller.stop} />
            </div>}
        </div>
      </form>
      {touch && (dock ? createPortal(<ComposerEditorTouchBar controller={props.controller} docked />, dock) : <ComposerEditorTouchBar controller={props.controller} />)}
    </div>;
}

const mentionParts = new WeakMap<HTMLElement, Exclude<ComposerPrompt[number], ComposerAttachment | {
  type: "text";
}>>();

/** What the editor shows for a draft, so an unchanged draft can skip the DOM write. */
function partsSignature(prompt: ComposerPrompt) {
  return prompt.map((part) => isAttachment(part) ? `a:${part.id}` : `${part.type}:${part.content}`).join("\u0000");
}

function renderComposerEditor(editor: HTMLDivElement, prompt: ComposerPrompt) {
  const active = document.activeElement === editor;
  editor.replaceChildren(...prompt.flatMap<Node>(part => {
    if (isAttachment(part)) return [];

    if (part.type === "text") return [document.createTextNode(part.content)];
    const mention = document.createElement("span");
    mentionParts.set(mention, part);
    mention.textContent = part.content;
    mention.contentEditable = "false";
    mention.dir = "auto";
    mention.style.unicodeBidi = "isolate";
    mention.dataset.mention = part.type === "file" && part.mime === "application/x-directory" ? "reference" : part.type;

    if (part.type === "session") mention.title = part.id;

    if (part.type === "agent") mention.dataset.name = part.name;

    if (part.type === "skill") {
      mention.dataset.id = part.id;
      mention.dataset.name = part.name;
    }

    if (part.type === "file") {
      mention.dataset.path = part.path;

      if (part.mime) mention.dataset.mime = part.mime;

      if (part.filename) mention.dataset.filename = part.filename;
    }

    return [mention];
  }));

  // Emptying the editor already collapses its caret to the start, which is also its end. Any selection call, even a
  // read, forces a layout, and a submit empties the editor from its key handler.
  if (!active || prompt.every(part => isAttachment(part) || part.type === "text" && !part.content)) return;
  const selection = window.getSelection();
  const range = document.createRange();
  range.selectNodeContents(editor);
  range.collapse(false);
  selection?.removeAllRanges();
  selection?.addRange(range);
}

function parseComposerEditor(editor: HTMLDivElement) {
  const parts: Exclude<ComposerPrompt[number], ComposerAttachment>[] = [];
  let buffer = "";
  let position = 0;

  const flush = () => {
    if (!buffer) return;
    parts.push({
      type: "text",
      content: buffer,
      start: position,
      end: position + buffer.length
    });
    position += buffer.length;
    buffer = "";
  };

  const mention = (element: HTMLElement) => {
    flush();
    const content = element.textContent ?? "";
    const original = mentionParts.get(element);

    if (original?.type === "session") {
      parts.push({
        ...original,
        content,
        start: position,
        end: position + content.length
      });
      position += content.length;

      return;
    }

    if (element.dataset.mention === "agent") {
      const agent: ComposerAgentPart = {
        type: "agent",
        name: element.dataset.name ?? content.slice(1),
        content,
        start: position,
        end: position + content.length
      };

      parts.push(original?.type === "agent" ? {
        ...original,
        ...agent
      } : agent);
      position += content.length;

      return;
    }

    if (element.dataset.mention === "skill") {
      const skill: ComposerSkillPart = {
        type: "skill",
        id: Skill.ID.make(element.dataset.id ?? content.slice(1)),
        name: Skill.Name.make(element.dataset.name ?? content.slice(1)),
        content,
        start: position,
        end: position + content.length
      };

      parts.push(original?.type === "skill" ? {
        ...original,
        ...skill
      } : skill);
      position += content.length;

      return;
    }

    const parsed: ComposerFilePart = {
      type: "file",
      path: element.dataset.path ?? content.slice(1),
      content,
      start: position,
      end: position + content.length
    };

    const file: ComposerFilePart = original?.type === "file" ? {
      ...original,
      ...parsed
    } : parsed;

    if (element.dataset.mime) file.mime = element.dataset.mime;

    if (element.dataset.filename) file.filename = element.dataset.filename;
    parts.push(file);
    position += content.length;
  };

  const visit = (node: Node) => {
    if (node.nodeType === Node.TEXT_NODE) {
      buffer += node.textContent ?? "";

      return;
    }

    if (!(node instanceof HTMLElement)) return;

    if (node.dataset.mention) {
      mention(node);

      return;
    }

    if (node.tagName === "BR") {
      buffer += "\n";

      return;
    }

    Array.from(node.childNodes).forEach(visit);
  };

  Array.from(editor.childNodes).forEach((node, index, nodes) => {
    visit(node);

    if (node instanceof HTMLElement && ["DIV", "P"].includes(node.tagName) && index < nodes.length - 1) buffer += "\n";
  });
  flush();

  if (parts.every(part => part.type === "text") && parts.every(part => part.content.replace(/[\n\u200B]/g, "") === "")) {
    return [{
      type: "text" as const,
      content: "",
      start: 0,
      end: 0
    }];
  }

  if (parts.length > 0) return parts;

  return [{
    type: "text" as const,
    content: "",
    start: 0,
    end: 0
  }];
}

function composerCursor(editor: HTMLDivElement) {
  const selection = window.getSelection();

  if (!selection?.rangeCount || !editor.contains(selection.anchorNode)) return editor.textContent?.length ?? 0;
  const range = selection.getRangeAt(0).cloneRange();
  range.selectNodeContents(editor);
  range.setEnd(selection.anchorNode!, selection.anchorOffset);

  return range.toString().length;
}

/**
 * Expands a line that holds only an opening fence into an empty fenced block with the caret on the
 * body line. Runs when the line is committed, not while its ticks are typed, so a language tag or a
 * longer nested run reaches the draft intact. Returns the caret after the edit, or undefined when the
 * draft is unchanged.
 */
function completeCodeFence(editor: HTMLDivElement) {
  const selection = window.getSelection();

  if (!selection?.rangeCount || !selection.isCollapsed) return;

  if (!selection.anchorNode || !editor.contains(selection.anchorNode)) return;
  const text = editor.textContent ?? "";
  const cursor = composerCursor(editor);
  const lineStart = text.lastIndexOf("\n", cursor - 1) + 1;
  const line = /^[ \t]*(`{3,}|~{3,})[ \t]*$/.exec(text.slice(lineStart, cursor));

  // A language tag or trailing text means the user is opening the block themselves.
  if (!line) return;

  if (text.slice(cursor).split("\n")[0].trim() !== "") return;

  // Inside an open fence this line closes it, so the block already exists.
  if (openFence(text.slice(0, lineStart))) return;

  // Close the block with the run the user typed, so a nested fence keeps its own length.
  const body = document.createTextNode(`\n\n${line[1]}`);
  const range = document.createRange();
  range.setStart(selection.anchorNode, selection.anchorOffset);
  range.collapse(true);
  range.insertNode(body);
  const caret = document.createRange();
  caret.setStart(body, 1);
  caret.collapse(true);
  selection.removeAllRanges();
  selection.addRange(caret);

  return composerCursor(editor);
}

/**
 * One image attachment: its bytes load through the composer's preview reader, and nothing renders until they arrive, so
 * a restored draft whose image id no longer resolves reads as missing rather than as a broken image.
 */
function AttachmentPreview(props: {
  attachment: { id: string; filename: string; type: string; path?: string }
  preview?: (attachment: never) => Promise<string | undefined>
  onAttachmentClick?: (attachment: never, element: HTMLElement) => void
}) {
  const [url] = useResource(
    props.attachment.id,
    // SAFETY: `preview` types its argument as never, which no value satisfies; it receives this component's own
    // attachment, the shape its reader was written for.
    () => props.preview?.(props.attachment as never) ?? Promise.resolve(undefined),
  )

  // Read state rather than the resource's value so loading never suspends: the route boundary would detach the screen
  // and drop editor focus.
  const src = url.state === "ready" ? url.latest : undefined
  const missing = url.state === "errored" || (url.state === "ready" && !url.latest)

  if (missing) return <div data-slot="composer-attachment-file" />

  if (!src) return <div data-slot="composer-attachment-placeholder" className="bg-v2-background-bg-layer-02" />

  return (
    <>
      <img
        data-slot="composer-attachment-image"
        src={src}
        alt={props.attachment.filename}
        // SAFETY: `onAttachmentClick` types its argument as never, which no value satisfies; it receives this
        // component's own attachment, the shape its handler was written for.
        onClick={(event) => props.onAttachmentClick?.(props.attachment as never, event.currentTarget)}
      />
      <div
        data-slot="composer-attachment-outline"
        className="absolute inset-0 shadow-[inset_0_0_0_0.5px_var(--v2-border-border-base)] pointer-events-none"
      />
    </>
  )
}

function ComposerAttachments(props: {
  attachments: ComposerAttachment[];
  uploads?: Upload[];
  comments?: ComposerComment[];
  // Files attached without a mention, such as one restored from a prompt another client sent.
  files?: Extract<ComposerComment, {
    type: "file";
  }>[];
  activeCommentID?: string;
  removeLabel: string;
  onAttachmentClick?: (attachment: ComposerAttachment, origin: HTMLElement) => void;
  preview: (attachment: ComposerAttachment) => Promise<string | undefined>;
  onAttachmentRemove: (attachment: ComposerAttachment) => void;
  onUploadCancel?: (upload: Upload) => void;
  onCommentClick?: (comment: ComposerComment) => void;
  onCommentRemove?: (comment: ComposerComment) => void;
  onFileRemove?: (file: Extract<ComposerComment, {
    type: "file";
  }>) => void;
  editingQuote?: string;
  quoteAnchor?: ReturnType<ComposerEditorModel["quoteAnchor"]>;
  onQuoteFocus?: () => void;
  onEditQuote?: (key?: string) => void;
  onQuoteComment?: (quote: Extract<ComposerComment, {
    type: "quote";
  }>, comment: string) => void;
  quoteSubmit?: ComposerEditorModel["view"]["submit"]["quote"];
  searchPaths?: (query: string) => Promise<string[]>;
}) {
  const i18n = useI18n();
  const percent = (upload: Upload) => upload.size === 0 ? 100 : Math.floor(upload.loaded / upload.size * 100);
  // The strip's edge fades only mark content that is actually scrolled out of view; a single attachment or a strip
  // that fits must not sit under a gradient.
  const [strip, setStrip] = useState({ start: false, end: false });
  // Each quoted comment's chip element, which an open comment editor is positioned against. Written by ref callbacks
  // during render, so it is a plain map rather than state: a write here must not schedule another render.
  const anchors = useRef<Record<string, HTMLElement | undefined>>({});

  const setAnchor = (key: string, element: HTMLElement | null) => {
    if (element) anchors.current[key] = element;
    else delete anchors.current[key];
  };

  const [stripViewport, setStripViewport] = useState<HTMLDivElement | null>(null);

  const updateStrip = () => {
    if (!stripViewport) return;
    const offset = Math.abs(stripViewport.scrollLeft);

    const next = {
      start: offset > 1,
      end: stripViewport.scrollWidth - stripViewport.clientWidth - offset > 1
    };

    // Unchanged edges must not schedule a render, or the effect that re-measures would loop.
    setStrip((current) => current.start === next.start && current.end === next.end ? current : next);
  };

  useResizeObserver(() => [stripViewport], updateStrip);
  // A lone attachment reads as a preview; every extra one steps the frame down, so four still sit in a single row.
  // Pictures, context files and uploads share this count, so a file chip is never smaller than the picture beside it.
  const count = props.attachments.length + (props.files?.length ?? 0) + (props.uploads?.length ?? 0);
  // A lone attachment reads as a preview; every extra one steps the frame down, so four still sit in a single row.
  const frame = count <= 1 ? "single" : count === 2 ? "pair" : count === 3 ? "triple" : "many";
  // A new chip changes the strip's scroll width without resizing the viewport, so re-measure after each update.
  // Attachment frames keep a fixed size per count, so their previews never change that width once mounted.
  useEffect(updateStrip, [props.attachments.length, props.files?.length, props.uploads?.length]);

  // Plain functions, not inline conditionals: the tooltip reads these from event handlers, outside any owner.
  const quoteTitle = (comment: ComposerComment) => comment.type === "quote" ? quoteTooltip(comment) : undefined;
  const quoteHint = (comment: ComposerComment) => comment.type === "quote" && props.editingQuote !== comment.key;

  // A context file chip has room for its type only, so a line selection moves into the tooltip beside the path.
  const fileTitle = (file: Extract<ComposerComment, {
    type: "file";
  }>) => {
    if (!file.selection) return file.path;

    const {
      startLine,
      endLine
    } = file.selection;

    return `${file.path}:${startLine === endLine ? startLine : `${startLine}-${endLine}`}`;
  };

  const commentActive = (comment: ComposerComment) => comment.key === props.activeCommentID || comment.key === props.editingQuote;

  const editing = props.comments?.find((comment): comment is Extract<ComposerComment, {
    type: "quote";
  }> => comment.type === "quote" && comment.key === props.editingQuote);

  return (props.attachments.length > 0 || (props.uploads?.length ?? 0) > 0 || (props.comments?.length ?? 0) > 0 || (props.files?.length ?? 0) > 0) && <div data-component="composer-attachments" data-slot="composer-attachments" className="relative">
        <div ref={setStripViewport} data-slot="composer-attachments-scroll" data-overflow-start={strip.start} data-overflow-end={strip.end} onScroll={updateStrip} className="flex flex-nowrap items-center gap-2 overflow-x-auto no-scrollbar ps-5 pe-2 pt-3 pb-0">
          {(props.comments ?? []).map(comment => <div
            key={comment.key}
            ref={(element) => setAnchor(comment.key, element)}
            className="relative group shrink-0"
          >
                <Tooltip value={comment.comment} placement="top" delayDuration={800} disabled={comment.type === "quote" || comment.type === "note" && !comment.comment.trim()} contentClass="max-w-[300px] break-words">
                  <CommentCard comment={comment.comment ?? ""} target={commentCardTarget(comment)} title={quoteTitle(comment)} tooltip={quoteHint(comment) || comment.type === "note" && !comment.comment.trim()} active={commentActive(comment)} onClick={() => {
            if (comment.type !== "quote") return props.onCommentClick?.(comment);
            props.onEditQuote?.(props.editingQuote === comment.key ? undefined : comment.key);
          }} />
                </Tooltip>
                <button type="button" onClick={() => {
          if (props.editingQuote === comment.key) props.onEditQuote?.();
          props.onCommentRemove?.(comment);
        }} className="absolute -top-1 -end-1 size-4 rounded-full bg-v2-icon-icon-muted outline-solid outline-1 outline-v2-icon-icon-contrast flex items-center justify-center hover-reveal group-hover:opacity-100" aria-label={props.removeLabel}>
                  <Icon name="outline-xmark" className="text-v2-icon-icon-contrast" />
                </button>
              </div>)}
          {(props.files ?? []).map(file => <div className="relative group shrink-0" data-slot="composer-context-file">
                <Tooltip value={fileTitle(file)} placement="top" contentClass="break-all">
                  <div data-slot="composer-attachment-frame" data-frame={frame}>
                    <div data-slot="composer-attachment-file">
                      <FileIcon node={{
                path: file.path,
                type: "file"
              }} />
                      <span data-slot="composer-attachment-file-label">
                        {typeLabel(file.name ?? file.path, "text/plain", i18n.t("ui.common.file"))}
                      </span>
                    </div>
                  </div>
                </Tooltip>
                <button type="button" onClick={() => props.onFileRemove?.(file)} className="absolute -top-1 -end-1 size-4 rounded-full bg-v2-icon-icon-muted outline-solid outline-1 outline-v2-icon-icon-contrast flex items-center justify-center hover-reveal group-hover:opacity-100" aria-label={props.removeLabel}>
                  <Icon name="outline-xmark" className="text-v2-icon-icon-contrast" />
                </button>
              </div>)}
          {props.attachments.map(attachment => {
        const image = attachment.mime.startsWith("image/");

        return <div data-slot="composer-attachment-frame" data-frame={frame} className="relative group shrink-0" key={attachment.id}>
                  <Tooltip value={attachment.type === "path" ? attachment.path : attachment.filename} placement="top" contentClass="break-all">
                    {image ? <AttachmentPreview attachment={attachment} preview={props.preview} onAttachmentClick={props.onAttachmentClick} /> : <div data-slot="composer-attachment-file">
                          <FileIcon node={{
                path: attachment.type === "path" ? attachment.path : attachment.filename,
                type: "file"
              }} />
                          <span data-slot="composer-attachment-file-label">
                            {typeLabel(attachment.filename, attachment.mime, i18n.t("ui.common.file"))}
                          </span>
                        </div>}
                  </Tooltip>
                  <button type="button" onClick={() => props.onAttachmentRemove(attachment)} className="absolute -top-1 -end-1 size-4 rounded-full bg-v2-icon-icon-muted outline-solid outline-1 outline-v2-icon-icon-contrast flex items-center justify-center hover-reveal group-hover:opacity-100" aria-label={props.removeLabel}>
                    <Icon name="outline-xmark" className="text-v2-icon-icon-contrast" />
                  </button>
                </div>;
      })}
          {(props.uploads ?? []).map(upload => <div className="relative group shrink-0" data-slot="composer-upload">
                <Tooltip value={upload.filename} placement="top" contentClass="break-all">
                  <div data-slot="composer-attachment-frame" data-frame={frame}>
                    <div data-slot="composer-attachment-file">
                      <ProgressCircle percentage={percent(upload)} />
                      <span data-slot="composer-attachment-file-label">{percent(upload)}%</span>
                    </div>
                  </div>
                </Tooltip>
                <button type="button" onClick={() => props.onUploadCancel?.(upload)} className="absolute -top-1 -end-1 size-4 rounded-full bg-v2-icon-icon-muted outline-solid outline-1 outline-v2-icon-icon-contrast flex items-center justify-center hover-reveal group-hover:opacity-100" aria-label={i18n.t("ui.promptInput.cancelUpload")}>
                  <Icon name="outline-xmark" className="text-v2-icon-icon-contrast" />
                </button>
              </div>)}
        </div>
        <div data-slot="composer-attachments-fade-left" className="pointer-events-none absolute inset-y-0 start-0 z-10 w-6 bg-[linear-gradient(to_right,var(--v2-background-bg-layer-01),transparent)] rtl:bg-[linear-gradient(to_left,var(--v2-background-bg-layer-01),transparent)]" />
        <div data-slot="composer-attachments-fade-right" className="pointer-events-none absolute inset-y-0 end-0 z-10 w-6 bg-[linear-gradient(to_left,var(--v2-background-bg-layer-01),transparent)] rtl:bg-[linear-gradient(to_right,var(--v2-background-bg-layer-01),transparent)]" />
        {editing && anchors.current[editing.key] && <QuoteCommentEditor anchor={anchors.current[editing.key]!} source={props.quoteAnchor} text={editing.text} comment={editing.comment ?? ""} mention={query => props.searchPaths?.(query) ?? Promise.resolve([])} send={props.quoteSubmit && {
      available: props.quoteSubmit.available(),
      delivery: props.quoteSubmit.delivery(),
      onSubmit: comment => props.quoteSubmit!.onSubmit(editing.key, comment)
    }} onSubmit={comment => {
      props.onQuoteComment?.(editing, comment);
      props.onEditQuote?.();
      props.onQuoteFocus?.();
    }} onClose={focus => {
      props.onEditQuote?.();

      if (focus) props.onQuoteFocus?.();
    }} />}
      </div>;
}

function ComposerEditorAddMenu(props: {
  disabled?: boolean;
  title: string;
  keybind?: string[];
  attachLabel: string;
  attachShortcut?: string;
  commandsLabel: string;
  contextLabel: string;
  shellLabel: string;
  onAttach: () => void;
  onCommands: () => void;
  onContext: () => void;
  onShell: () => void;
}) {
  const focus = pointerFocusReturn();

  return <Tooltip placement="top" value={<>
          {props.title}
          <Keybind keys={props.keybind ?? []} variant="neutral" />
        </>}>
      <Menu gutter={6} modal={false} placement="top-start">
        <Menu.Trigger {...focus.trigger} as={IconButton} data-action="composer-attach" type="button" icon={<Icon name="plus" />} variant="ghost-muted" size="large" disabled={props.disabled} aria-label={props.title} />
        {createPortal(<Menu.Content onCloseAutoFocus={focus.onCloseAutoFocus} className="composer-overlay-surface [&_[data-slot=menu-v2-item-shortcut]]:min-w-5 [&_[data-slot=menu-v2-item-shortcut]]:justify-center" style={{
        minWidth: "180px"
      }}>
            <Menu.Item onSelect={props.onAttach} shortcut={props.attachShortcut}>
              {props.attachLabel}
            </Menu.Item>
            <Menu.Separator />
            <Menu.Item onSelect={props.onCommands} shortcut="/">
              {props.commandsLabel}
            </Menu.Item>
            <Menu.Item onSelect={props.onContext} shortcut="@">
              {props.contextLabel}
            </Menu.Item>
            <Menu.Item onSelect={props.onShell} shortcut="!">
              {props.shellLabel}
            </Menu.Item>
          </Menu.Content>, document.body)}
      </Menu>
    </Tooltip>;
}

/**
 * A menu returns focus to its trigger when it closes. Closing with Escape counts as keyboard use, so Chromium would
 * ring a trigger the pointer opened; restore focus without the ring and keep it for keyboard opens.
 */
function pointerFocusReturn() {
  let pointer: HTMLElement | undefined;

  return {
    trigger: {
      onPointerDown: (event: React.PointerEvent<HTMLElement>) => {
        pointer = event.currentTarget;
      },
      onKeyDown: (event: React.KeyboardEvent<HTMLElement>) => {
        if (event.key !== "Escape") pointer = undefined;
      }
    },
    onCloseAutoFocus: (event: Event) => {
      if (!pointer) return;
      event.preventDefault();
      const active = document.activeElement;

      // An outside press already moved focus where it belongs.
      if (active && active !== document.body && !active.closest('[role="menu"]')) return;
      pointer.focus({
        preventScroll: true,
        focusVisible: false
      });
    }
  };
}

function ComposerEditorConfiguredSelect(props: {
  mobileDrawer?: boolean;
  fitMenuToOptions?: boolean;
  title: string;
  keybind?: string[];
  control: ComposerSelectControl;
  model?: boolean;
  className?: string;
}) {
  const current = () => props.control.current();
  const providerID = () => props.control.options().find(option => option.id === current())?.providerID;
  // The provider icon only exists for a model choice, and only once the provider is known.
  const provider = props.model ? providerID() : undefined

  return <ComposerEditorSelect mobileDrawer={props.mobileDrawer} fitMenuToOptions={props.fitMenuToOptions} title={props.title} className={props.className} keybind={props.control.keybind?.() ?? props.keybind} options={props.control.options()} current={current()} currentIcon={provider ? <ProviderModelIcon provider={{
    id: provider,
    name: provider
  }} className="shrink-0 opacity-60" /> : undefined} onSelect={props.control.onSelect} />;
}

/** The selected option's icon, when it has one and no caller-provided icon overrides it. */
function selectionIcon(option: ComposerOption | undefined) {
  if (!option?.icon) return undefined

  return <Icon name={option.icon} className="shrink-0 opacity-60" />
}

function ComposerEditorSelect(props: {
  mobileDrawer?: boolean;
  /** Size the menu to its longest option instead of the shared 160px minimum, with room before the check. */
  fitMenuToOptions?: boolean;
  title: string;
  keybind?: string[];
  options: ComposerOption[];
  current: string;
  currentIcon?: ReactElement;
  className?: string;
  onOpenChange?: (open: boolean) => void;
  onSelect: (id: string) => void;
}) {
  const mobile = useMediaQuery("(max-width: 767px)");

  const [store, setStore] = useState({
    open: false,
    loaded: false,
  });

  const focus = pointerFocusReturn();
  const trigger = useRef<HTMLButtonElement | null>(null);

  const setOpen = (open: boolean) => {
    // Once the drawer has loaded it stays mounted, so reopening it does not reload the list.
    setStore((current) => ({ open, loaded: current.loaded || open }));
    props.onOpenChange?.(open);
  };

  useEffect(() => {
    if (!mobile && store.open) setOpen(false);
  }, [mobile, store.open]);
  const selected = () => props.options.find(option => option.id === props.current);

  const content = () => <>
      {props.currentIcon ?? selectionIcon(selected())}
      <span className="truncate capitalize leading-5">{selected()?.label ?? props.current}</span>
    </>;

  return <Tooltip inactive={props.mobileDrawer && mobile} placement="top" value={<>
          {props.title}
          <Keybind keys={props.keybind ?? []} variant="neutral" />
        </>}>
      {props.mobileDrawer && mobile ? <><Button ref={trigger} variant="ghost-muted" size="normal" className={`max-w-[220px] justify-start ![font-weight: 400] ${props.className ?? ""}`} aria-label={props.title} aria-haspopup="dialog" aria-expanded={store.open} onClick={() => setOpen(true)}>
          {content()}
        </Button>{store.loaded && <Suspense>
            <MobilePanelDrawer hideHeader title={props.title} open={store.open} onOpenChange={setOpen} returnFocus={() => trigger.current ?? undefined}>
              <div className="flex flex-col overflow-hidden rounded-lg border border-v2-border-border-base bg-v2-background-bg-layer-02 divide-y divide-v2-border-border-base">
                {props.options.map(option => <Button variant="ghost" className="w-full !h-10 !justify-start !rounded-none !px-3 !font-[400] capitalize focus-visible:!outline-offset-[-2px]" aria-pressed={props.current === option.id} data-state={props.current === option.id ? "pressed" : undefined} onClick={() => {
              props.onSelect(option.id);
              setOpen(false);
            }}>
                      {option.icon && <Icon name={option.icon} />}
                      {option.label}
                      {props.current === option.id && <Icon name="check" className="ms-auto" />}
                    </Button>)}
              </div>
            </MobilePanelDrawer>
          </Suspense>}</> : <Menu gutter={6} modal={false} placement="top-start" onOpenChange={props.onOpenChange}>
            <Menu.Trigger {...focus.trigger} as={Button} variant="ghost-muted" size="normal" className={`max-w-[220px] justify-start ![font-weight: 400] ${props.className ?? ""}`} aria-label={props.title}>
              {content()}
            </Menu.Trigger>
            {createPortal(<Menu.Content onCloseAutoFocus={focus.onCloseAutoFocus} className="composer-overlay-surface">
                <Menu.RadioGroup value={props.current} onValueChange={props.onSelect}>
                  {props.options.map(option => <Menu.RadioItem value={option.id} className={props.fitMenuToOptions ? "capitalize !gap-6" : "capitalize"} closeOnSelect>
                        {option.icon && <Icon name={option.icon} className="shrink-0 opacity-60" />}
                        {option.label}
                      </Menu.RadioItem>)}
                </Menu.RadioGroup>
              </Menu.Content>, document.body)}
          </Menu>}
    </Tooltip>;
}

function ComposerEditorPopover(props: {
  id?: string;
  emptyLabel: string;
  items: ComposerSuggestion[];
  activeID?: string;
  history?: ComposerMode;
  onClose?: () => void;
  search?: {
    value: string;
    label: string;
    placeholder: string;
    onValueChange: (value: string) => void;
    onKeyDown: (event: KeyboardEvent) => void;
  };
  boundary?: () => HTMLElement | undefined;
  onActiveChange: (item: ComposerSuggestion) => void;
  onSelect: (item: ComposerSuggestion) => void;
}) {
  const i18n = useI18n();
  // useId 不能不条件调用：props.id 存在时也要照常生成，否则首末次渲染的 hook 顺序会错位。
  const generatedID = useId();
  const listID = props.id ?? generatedID;
  const container = useRef<HTMLDivElement | null>(null);
  const list = useRef<HTMLDivElement | null>(null);
  const historyList = useRef<HTMLDivElement | null>(null);
  // Destructured so the narrowed type survives into the inline handlers below.
  const search = props.search;

  const [store, setStore] = useState({
    maxHeight: COMPOSER_SUGGESTION_MAX_HEIGHT,
    // A height transition interpolates pixels, not `auto`, so the panel tracks its content and stays capped.
    contentHeight: 0,
  });

  const resize = (height: number) =>
    setStore((current) => ({
      ...current,
      maxHeight: composerSuggestionMaxHeight(height, props.search !== undefined || !!props.history, !!props.history),
    }));

  // The panel's own padding is inside its border box, so the content height alone would clip the last row.
  const panelHeight = () => Math.min(store.contentHeight + COMPOSER_SUGGESTION_TOP_PADDING * 2, store.maxHeight);
  useEffect(() => {
    if (!props.history || !props.activeID) return;

    const frame = requestAnimationFrame(() => container.current?.querySelector("[data-active]")?.scrollIntoView({
      block: "nearest"
    }));

    return () => cancelAnimationFrame(frame);
  }, [props.history, props.activeID]);
  useEffect(() => {
    if (!props.history) return;

    const dismiss = (event: Event) => {
      if (!(event.target instanceof Node) || container.current?.contains(event.target)) return;
      props.onClose?.();
    };

    document.addEventListener("pointerdown", dismiss);
    document.addEventListener("focusin", dismiss);

    return () => {
      document.removeEventListener("pointerdown", dismiss);
      document.removeEventListener("focusin", dismiss);
    };
  }, [props.history]);

  // A detached boundary (e.g. the previous session's timeline while the next one loads) measures 0px.
  const boundary = () => {
    const element = props.boundary?.();

    return element?.isConnected ? element : undefined;
  };

  useEffect(() => {
    resize(boundary()?.clientHeight ?? COMPOSER_SUGGESTION_MAX_HEIGHT * 2)
  }, [props.boundary]);
  useResizeObserver(() => [boundary()], () => {
    const element = boundary()

    if (element) resize(element.clientHeight)
  });
  // The suggestion list reports its own height so the panel can open exactly as tall as its rows.
  const [content, setContent] = useState<HTMLDivElement | null>(null)
  useResizeObserver(
    () => [content],
    () => {
      if (!content) return
      setStore((current) => ({ ...current, contentHeight: Math.min(content.offsetHeight, current.maxHeight) }))
    },
    content,
  );

  return <div ref={container} data-component="composer-suggestions" className={clsx("composer-overlay-surface absolute inset-x-0 -top-2 z-40 flex -translate-y-full scroll-pb-[18px] flex-col p-1 no-scrollbar", {
    "overflow-y-auto": !props.history,
    "overflow-hidden": !!props.history,
    "transition-[height] duration-[200ms] ease-[cubic-bezier(0.645,0.045,0.355,1)] motion-reduce:transition-none": !props.history
  })} style={props.history ? {
    maxHeight: `${store.maxHeight}px`
  } : {
    height: store.contentHeight ? `${panelHeight()}px` : undefined,
    maxHeight: `${store.maxHeight}px`
  }} onMouseDown={event => event.preventDefault()}>
      <div ref={setContent} className={clsx("flex flex-col", {
      "shrink-0": !props.history,
      "min-h-0 flex-1": !!props.history
    })}>
        {props.history && <>{search && <div className="flex h-[30px] shrink-0 items-center px-2">
                <input ref={(element) => {
                  if (!element) return
                  requestAnimationFrame(() => element.isConnected && element.focus())
                }} value={search.value} aria-label={search.label} placeholder={search.placeholder} autoComplete="off" spellCheck={false} className="w-full bg-transparent text-[13px] leading-5 text-v2-text-text-base outline-none placeholder:text-v2-text-text-faint" role="combobox" aria-expanded="true" aria-autocomplete="list" aria-controls={listID} aria-activedescendant={props.activeID ? `${listID}-${props.activeID}` : undefined} onInput={event => search.onValueChange(event.currentTarget.value)} onKeyDown={(event) => search.onKeyDown(event.nativeEvent)} onMouseDown={event => event.stopPropagation()} />
              </div>}<MenuScroll className="min-h-0 flex-1">
            <div ref={historyList} id={listID} role="listbox" aria-label={i18n.t("ui.promptInput.history")} className="palette-menu-list flex flex-col">
              <SelectionIndicator container={() => historyList.current ?? undefined} selector={'[data-suggestion-id][data-active]'} attribute="data-active" />
              {props.items.length ? props.items.map(item => <button id={`${listID}-${item.id}`} type="button" role="option" aria-selected={props.activeID === item.id} tabIndex={-1} data-suggestion-id={item.id} data-active={props.activeID === item.id ? "" : undefined} className="palette-menu-row" data-size="compact" onPointerMove={event => {
              if (event.movementX || event.movementY) props.onActiveChange(item);
            }} onClick={() => props.onSelect(item)}>
                      <bdi dir={props.history === "shell" ? "ltr" : "auto"} className="palette-menu-title flex-1 text-start" style={{
                fontFamily: props.history === "shell" ? "var(--font-family-mono)" : undefined,
                fontWeight: props.history === "shell" ? 400 : "var(--font-weight-regular)"
              }}>
                        {item.label || item.description || i18n.t("ui.promptInput.history.contextOnly")}
                      </bdi>
                      {item.description && <Icon name="file-document" size="small" className="shrink-0 text-v2-icon-icon-muted" />}
                    </button>) : <div className="flex h-[30px] items-center px-2 text-[13px] leading-5 text-v2-text-text-muted">
                    {props.emptyLabel}
                  </div>}
            </div>
          </MenuScroll></>}
        {!props.history && <>{search && <div className="flex h-[30px] shrink-0 items-center px-2">
                <input ref={(element) => { requestAnimationFrame(() => element?.focus()) }} value={search.value} aria-label={search.label} placeholder={search.placeholder} className="w-full bg-transparent text-[13px] leading-5 text-v2-text-text-base outline-none placeholder:text-v2-text-text-faint" onInput={event => search.onValueChange(event.currentTarget.value)} onKeyDown={(event) => search.onKeyDown(event.nativeEvent)} onMouseDown={event => event.stopPropagation()} />
              </div>}{props.items.length > 0 ? <div ref={list} id={listID} role="listbox" aria-label={i18n.t("ui.promptInput.suggestions")} className="relative flex flex-col">
              <SelectionIndicator container={() => list.current ?? undefined} selector={'[data-suggestion-id][data-active]'} attribute="data-active" />
              {props.items.map(item => <button id={`${listID}-${item.id}`} type="button" role="option" aria-selected={props.activeID === item.id} tabIndex={-1} data-suggestion-id={item.id} data-active={props.activeID === item.id ? "" : undefined} className="flex h-[30px] w-full shrink-0 items-center gap-2 rounded-lg px-2 text-start text-[13px] leading-5" onPointerMove={event => {
            if (event.movementX || event.movementY) props.onActiveChange(item);
          }} onClick={() => props.onSelect(item)}>
                    <div className="flex min-w-0 flex-1 items-center gap-2">
                      <ComposerSuggestionIcon item={item} />
                      <bdi dir="auto" className="shrink-0 truncate text-v2-text-text-base">
                        {item.label}
                      </bdi>
                      {item.description && <span className="min-w-0 truncate text-[12px] leading-4 text-v2-text-text-muted">
                          {item.description}
                        </span>}
                    </div>
                    {!!item.keybind?.length && <span className="shrink-0 text-[11px] leading-4 tracking-[0.02em] text-v2-text-text-muted">
                        {item.keybind?.join("+")}
                      </span>}
                  </button>)}
            </div> : <div className="flex h-[30px] items-center px-2 text-[13px] leading-5 text-v2-text-text-muted">
                {props.emptyLabel}
              </div>}</>}
      </div>
    </div>;
}

function composerSuggestionMaxHeight(boundaryHeight: number, search: boolean, history = false) {
  const reserve = Math.min(COMPOSER_SUGGESTION_CONTEXT_RESERVE, boundaryHeight / 4);
  const limit = Math.min(COMPOSER_SUGGESTION_MAX_HEIGHT, boundaryHeight - reserve);
  // The panel pads its top and bottom edges, and the search field sits above the rows, so a cap that leaves out the
  // bottom padding cuts the last row short.
  const chrome = COMPOSER_SUGGESTION_TOP_PADDING * 2 + (search ? COMPOSER_SUGGESTION_SEARCH_HEIGHT : 0);
  const row = COMPOSER_SUGGESTION_ROW_HEIGHT;
  const peek = history ? 0 : COMPOSER_SUGGESTION_ROW_PEEK;

  if (limit < chrome + row + peek) return limit;

  return chrome + Math.floor((limit - chrome - peek) / row) * row + peek;
}

function ComposerEditorSubmitButton(props: {
  mode: ComposerMode;
  stopping: boolean;
  busy?: boolean;
  disabled: boolean;
  sendLabel: string;
  stopLabel: string;
  onSubmit: () => void;
  onStop: () => void;
}) {
  return <Tooltip placement="top" inactive={!props.stopping && props.disabled} value={props.stopping ? props.stopLabel : props.sendLabel}>
      <IconButton data-action="composer-submit" type="button" disabled={!props.stopping && props.disabled} tabIndex={props.mode === "normal" ? undefined : -1} icon={<span data-slot="composer-submit-glyphs" data-mode={props.mode === "shell" ? "shell" : "normal"} data-stopping={props.stopping ? "" : undefined} data-held={props.busy && !props.stopping ? "" : undefined}>
            <span data-slot="composer-submit-glyph" data-glyph="loader">
              <Loader className="size-4" />
            </span>
            <span data-slot="composer-submit-glyph" data-glyph="send">
              <Icon name="arrow-up" />
            </span>
            <span data-slot="composer-submit-glyph" data-glyph="undo">
              <Icon name="arrow-undo-down" />
            </span>
            <span data-slot="composer-submit-glyph" data-glyph="stop">
              <Icon name="stop" />
            </span>
          </span>} aria-busy={props.busy && !props.stopping} variant="submit" className="size-8 rounded-full p-2" aria-label={props.stopping ? props.stopLabel : props.sendLabel} onClick={event => {
      event.preventDefault();
      event.stopPropagation();

      if (props.stopping) {
        props.onStop();

        return;
      }

      props.onSubmit();
    }} />
    </Tooltip>;
}

// The composer's actions on a touch device, where Return only adds a line: this bar is the one way to send, steer,
// queue or stop, and every target is at least 44px. Docked, it spans the bottom of the shell, which is the top of the
// keyboard while one is open. Buttons keep the editor focused so the keyboard stays open.
function ComposerEditorTouchBar(props: {
  controller: ComposerEditorModel;
  docked?: boolean;
}) {
  const i18n = useI18n();
  const state = props.controller.state;
  const view = props.controller.view;
  const keep = (event: React.SyntheticEvent) => event.preventDefault();

  // Docked, the bar is the bottom edge and pads itself for the home indicator, so the shell's main area and a bottom
  // titlebar stop doing so.
  useEffect(() => {
    if (!props.docked) return;
    const root = document.documentElement;
    root.style.setProperty("--shell-safe-area-bottom", "0px");

    return () => {
      root.style.removeProperty("--shell-safe-area-bottom");
    };
  }, [props.docked]);

  // The delivery the desktop toolbar offers on Mod+Enter. Read during render, so it follows the draft and the queue.
  const alternate = (() => {
    const queue = view.submit.queue;

    if (state.mode !== "normal" || !queue || !props.controller.canSubmit()) return undefined;

    if (queue.editing()) return "steer" as const;

    return queue.alternate();
  })();

  const label = () => {
    const queue = view.submit.queue;

    if (state.mode !== "normal" || !queue) return i18n.t("ui.promptInput.send");

    // A submit while editing puts the prompt back in the queue; the alternate steers it.
    if (queue.editing()) return i18n.t("ui.promptInput.queue");

    if (!queue.alternate()) return i18n.t("ui.promptInput.send");

    return queue.delivery() === "queue" ? i18n.t("ui.promptInput.queue") : i18n.t("ui.promptInput.steer");
  };

  const busy = () => (view.submit.busy?.() ?? false) && !view.submit.stopping();

  return <div data-slot="composer-touch-bar" className={clsx("flex shrink-0 items-center gap-1 bg-v2-background-bg-base", {
    "mt-2 h-14 rounded-xl border-[0.5px] border-v2-border-border-base px-1.5": !props.docked,
    "box-content h-14 border-t-[0.5px] border-v2-border-border-base px-2 pb-[var(--safe-area-inset-bottom,env(safe-area-inset-bottom,0px))]": !!props.docked
  })}>
      {state.mode === "normal" ? <><IconButton data-action="composer-attach-file" variant="ghost-muted" className="size-11 rounded-full" icon={<Icon name="plus" />} aria-label={i18n.t("ui.promptInput.add")} disabled={view.draftOnly} onMouseDown={keep} onClick={props.controller.attach} />{([{
        action: "composer-commands",
        glyph: "/",
        label: "ui.promptInput.commands",
        run: "openCommands"
      }, {
        action: "composer-context",
        glyph: "@",
        label: "ui.promptInput.context",
        run: "openContext"
      }, {
        action: "composer-shell",
        glyph: "!",
        label: "ui.promptInput.shell",
        run: "openShell"
      }] as const).map(key => <IconButton data-action={key.action} variant="ghost-muted" className="size-11 rounded-full" icon={<span className="font-mono text-[17px] leading-5">{key.glyph}</span>} aria-label={i18n.t(key.label)} disabled={view.draftOnly} onMouseDown={keep} onClick={() => props.controller[key.run]()} />)}</> : <Button data-action="composer-exit-shell" variant="ghost-muted" className="h-11 rounded-full px-3 text-[15px] leading-5" onMouseDown={keep} onClick={() => {
      props.controller.dispatch({
        type: "mode.normal"
      });
      props.controller.restoreFocus();
    }}>
            {i18n.t("ui.promptInput.exitShell")}
          </Button>}
      <div className="flex-1" />
      {!view.submit.stopping() ? <>{alternate && <Button data-action="composer-alternate-delivery" variant="neutral" className="h-11 rounded-full px-4 text-[15px] leading-5" onMouseDown={keep} onClick={() => props.controller.submit({
        alternate: true
      })}>
              {alternate === "steer" ? i18n.t("ui.promptInput.steer") : i18n.t("ui.promptInput.queue")}
            </Button>}<Button data-action="composer-submit" variant="submit" className="h-11 gap-1.5 rounded-full px-4 text-[15px] leading-5" disabled={!props.controller.canSubmit()} aria-busy={busy()} onMouseDown={keep} onClick={() => props.controller.submit()}>
          {label()}
          {busy() ? <Loader className="size-4" /> : <Icon name={state.mode === "shell" ? "arrow-undo-down" : "arrow-up"} />}
        </Button></> : <Button data-action="composer-submit" variant="neutral" className="h-11 gap-2 rounded-full px-4 text-[15px] leading-5" onMouseDown={keep} onClick={props.controller.stop}>
            <Icon name="stop" size="small" />
            {i18n.t("ui.promptInput.stop")}
          </Button>}
    </div>;
}

function ComposerSuggestionIcon(props: {
  item: ComposerSuggestion;
}) {
  if (props.item.kind === "session") return <Icon name="speech-bubble" size="small" className="shrink-0" />;

  if (props.item.kind === "agent") return <Icon name="brain" size="small" className="shrink-0 text-icon-info-active" />;

  if (props.item.kind === "skill") return <Icon name="post-skill" size="small" className="shrink-0" />;

  if (props.item.kind === "command") return <Icon name="code-slash" size="small" className="shrink-0 text-v2-icon-icon-muted" />;

  return <FileIcon node={{
    path: props.item.path ?? props.item.label,
    type: props.item.kind === "reference" ? "directory" : "file"
  }} className="size-4 shrink-0" />;
}