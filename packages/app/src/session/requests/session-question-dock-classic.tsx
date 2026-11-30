/** @jsxImportSource react */
import { clsx } from "clsx";
import { useEffect, useMemo, useState, type CSSProperties } from "react";
import { useResizeObserver } from "@aicraft/ui/react";
import type { Component } from "@aicraft/ui/react";
import { applyRecipe } from "./store-recipe";

import { useMutation } from "@tanstack/react-query";
import { Button } from "@aicraft/ui/button";
import { IconButton } from "@aicraft/ui/icon-button";
import { Tooltip } from "@aicraft/ui/tooltip";
import { DockPrompt } from "@aicraft/session-ui/dock-prompt";
import { LinkedText } from "@aicraft/session-ui/linked-text";
import { Icon } from "@aicraft/ui/icon";
import { Keybind } from "@aicraft/ui/keybind";
import { TextInput } from "@aicraft/ui/text-input";
import { useSpring } from "@aicraft/ui/motion-spring";
import { observeReducedMotion, prefersReducedMotion } from "@aicraft/ui/motion";
import { showToast } from "@/shell/notifications/toast";
import type { FormAnswer, FormInfo, FormMultiselectField, FormStringField } from "@aicraft/client/promise";
import { useLanguage } from "@/runtime/i18n/language";
import { useServerSDK } from "@/runtime/server/client";
import { ScopedKey } from "@/runtime/server/scope";
import { useCommand } from "@/shell/commands/command";
import { questionCache } from "./question-state";
const IS_MAC = /(Mac|iPod|iPhone|iPad)/.test(navigator.platform);
type QuestionField = FormStringField | FormMultiselectField;
function questionField(field: FormInfo["fields"][number]): field is QuestionField {
  return field.type === "string" || field.type === "multiselect";
}
function Mark(props: {
  multi: boolean;
  picked: boolean;
}) {
  return <span data-slot="question-option-check" aria-hidden="true">
      <span data-slot="question-option-box" data-type={props.multi ? "checkbox" : "radio"} data-picked={props.picked}>
        {props.multi ? <Icon name="check" size="normal" /> : <span data-slot="question-option-radio-dot" />}
      </span>
    </span>;
}
function Option(props: {
  multi: boolean;
  picked: boolean;
  label: string;
  description?: string;
  number: number;
  disabled: boolean;
  ref?: (el: HTMLDivElement) => void;
  onFocus?: VoidFunction;
  onClick: VoidFunction;
}) {
  let pointer: {
    x: number;
    y: number;
  } | undefined;
  return <div ref={props.ref} data-slot="question-option" data-picked={props.picked} data-disabled={props.disabled} role={props.multi ? "checkbox" : "radio"} aria-checked={props.picked} aria-keyshortcuts={props.number <= 9 ? String(props.number) : undefined} aria-disabled={props.disabled} tabIndex={props.disabled ? -1 : 0} onFocus={props.onFocus} onPointerDown={event => pointer = {
    x: event.clientX,
    y: event.clientY
  }} onClick={event => {
    const moved = pointer && (event.clientX !== pointer.x || event.clientY !== pointer.y);
    pointer = undefined;
    if (props.disabled) return;
    const selection = window.getSelection();

    // Padding and nonselectable marks can retain an old highlight without selecting text.
    if (event.detail > 0 && (moved || event.shiftKey) && !(event.target instanceof Element && event.target.closest('[data-slot="question-option-check"]')) && selection && !selection.isCollapsed && selection.getRangeAt(0).intersectsNode(event.currentTarget)) return;
    props.onClick();
  }} onKeyDown={event => {
    if (event.defaultPrevented || event.nativeEvent.isComposing || event.altKey || event.ctrlKey || event.metaKey) return;
    if (event.key !== " " && event.key !== "Enter") return;
    event.preventDefault();
    if (event.key === " " && event.repeat) return;
    if (!props.disabled) props.onClick();
  }}>
      <Mark multi={props.multi} picked={props.picked} />
      <span data-slot="question-option-main">
        <span data-slot="option-label">
          <bdi>{props.label}</bdi>
        </span>
        {props.description && <span data-slot="option-description">
            <bdi>{props.description}</bdi>
          </span>}
      </span>
      {props.number <= 9 && <Keybind keys={[String(props.number)]} variant={props.picked ? "outline" : "neutral"} data-slot="question-option-shortcut" aria-hidden="true" />}
    </div>;
}
export const SessionQuestionDockClassic: Component<{
  request: FormInfo;
  onSubmit: () => void;
}> = (props) => {
  const serverSDK = useServerSDK();
  const language = useLanguage();
  const command = useCommand();
  const cacheKey = ScopedKey.from(serverSDK.scope, props.request.id);
  const questions = useMemo(() => props.request.fields.filter(questionField).map(field => ({
    field,
    header: field.title ?? "",
    question: field.description ?? field.title ?? "",
    options: field.type === "string" ? field.options ?? [] : field.options,
    multiple: field.type === "multiselect"
  })), []);
  const total = useMemo(() => questions.length, [questions]);
  const cached = questionCache.get(cacheKey);
  const [store, setStore] = useState<{
    tab: number
    answers: string[][]
    custom: string[]
    customOn: boolean[]
    editing: boolean
    keyboard: boolean
    reducedMotion: boolean
    focus: number
    minimized: boolean
    optionsHeight: number
  }>({
    tab: cached?.tab ?? 0,
    answers: cached?.answers ?? [],
    custom: cached?.custom ?? [],
    customOn: cached?.customOn ?? [],
    editing: false,
    keyboard: false,
    reducedMotion: prefersReducedMotion(),
    focus: 0,
    minimized: false,
    optionsHeight: 180,
  });
  // Solid's store accepted a recipe that rewrites a field in place, including the function form
  // `d.x = (current) => next`. React state is replaced instead, so the recipe runs against a copy and a
  // field assigned a function receives the previous value, as the store did.
  const mutate = (recipe: (draft: typeof store) => void) =>
    setStore((current) => applyRecipe(current, recipe));
  useEffect(() => {
    return observeReducedMotion(() => mutate(d => {
      d.reducedMotion = prefersReducedMotion();
    }));
  }, []);
  let root: HTMLDivElement | undefined;
  let detailsRef: HTMLDivElement | undefined;
  let optionsRef: HTMLDivElement | undefined;
  let customRef: HTMLButtonElement | undefined;
  let customInput: HTMLInputElement | undefined;
  let optsRef: HTMLDivElement[] = [];
  let replied = false;
  let focusFrame: number | undefined;
  const question = useMemo(() => questions[store.tab], [questions]);
  const options = useMemo(() => question?.options ?? [], [question]);
  const input = useMemo(() => store.custom[store.tab] ?? "", []);
  const on = useMemo(() => store.customOn[store.tab] === true, []);
  const multi = useMemo(() => question?.multiple === true, [question]);
  const count = useMemo(() => options.length + 1, [options]);
  const summary = useMemo(() => {
    if (total === 1) return language.t("session.question.title");
    const n = Math.min(store.tab + 1, total);
    return language.t("session.question.progress", {
      current: n,
      total: total
    });
  }, [total]);
  const customLabel = () => language.t("ui.question.custom.answerPlaceholder");
  const last = useMemo(() => store.tab >= total - 1, [total]);
  const collapse = useSpring(() => (store.minimized ? 1 : 0), {
    visualDuration: 0.3,
    bounce: 0
  }, () => store.reducedMotion || store.keyboard ? store.minimized : undefined);
  const hidden = useMemo(() => Math.max(0, Math.min(1, collapse)), []);
  const optionsOff = useMemo(() => hidden > 0.98, [hidden]);
  const customUpdate = (value: string, selected: boolean = on) => {
    const prev = input.trim();
    const next = value.trim();
    mutate(d => {
      d.custom[d.tab] = value;
    });
    if (!selected) return;
    if (multi) {
      mutate(d => {
        const current = d.answers[d.tab] ?? [];
        const removed = prev ? current.filter((item: string) => item.trim() !== prev) : current;
        if (!next) return void (d.answers[d.tab] = removed);
        if (removed.some((item: string) => item.trim() === next)) return void (d.answers[d.tab] = removed);
        d.answers[d.tab] = [...removed, next];
      });
      return;
    }
    mutate(d => {
      d.answers[d.tab] = next ? [next] : [];
    });
  };
  const measure = () => {
    if (!root) return;
    const scroller = document.querySelector('[data-slot="session-timeline-scroll"] > .scroll-view__viewport');
    const head = scroller instanceof HTMLElement ? scroller.firstElementChild : undefined;
    const top = head instanceof HTMLElement && head.classList.contains("sticky") ? head.getBoundingClientRect().bottom : scroller instanceof HTMLElement ? scroller.getBoundingClientRect().top : 0;
    const dock = root.closest('[data-component="session-composer-dock"]');
    // In the app this row can have zero height and overflow upward; the containing panel bounds the question.
    const column = bounds(dock?.parentElement);
    const parent = dock?.parentElement?.getBoundingClientRect();
    const edge = parent && parent.width > 0 ? parent.bottom : Infinity;
    const view = window.visualViewport ? window.visualViewport.offsetTop + window.visualViewport.height : Infinity;
    const bottom = Math.min(window.innerHeight, view, column?.bottom ?? Infinity, edge);
    const around = dock instanceof HTMLElement ? Math.max(0, dock.getBoundingClientRect().height - root.getBoundingClientRect().height) : 0;
    const gap = 8;
    const max = Math.max(240, Math.floor(bottom - Math.max(0, top, column?.top ?? 0) - around - gap));
    root.style.setProperty("--question-prompt-max-height", `${max}px`);
  };
  const clamp = (i: number) => Math.max(0, Math.min(count - 1, i));
  const pickFocus = (tab: number = store.tab) => {
    const list = questions[tab]?.options ?? [];
    if (store.customOn[tab] === true) return list.length;
    return Math.max(0, list.findIndex(item => store.answers[tab]?.includes(item.value) ?? false));
  };
  const focus = (i: number) => {
    const next = clamp(i);
    mutate(d => {
      d.focus = next;
    });
    if (store.editing) return;
    if (focusFrame !== undefined) cancelAnimationFrame(focusFrame);
    focusFrame = requestAnimationFrame(() => {
      focusFrame = undefined;
      const el = next === options.length ? customRef : optsRef[next];
      el?.focus({
        preventScroll: true
      });
      const row = el?.closest<HTMLElement>('[data-slot="question-option"]');
      if (!row || !optionsRef) return;
      optionsRef.scrollTop = Math.min(row.offsetTop, Math.max(optionsRef.scrollTop, row.offsetTop + row.offsetHeight - optionsRef.clientHeight));
    });
  };
  useEffect(() => {
    let raf: number | undefined;
    const update = () => {
      if (raf !== undefined) cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => {
        raf = undefined;
        measure();
      });
    };
    measure();
    window.addEventListener("resize", update);
    window.visualViewport?.addEventListener("resize", update);
    window.visualViewport?.addEventListener("scroll", update);
    return () => {
      window.removeEventListener("resize", update);
      window.visualViewport?.removeEventListener("resize", update);
      window.visualViewport?.removeEventListener("scroll", update);
      if (raf !== undefined) cancelAnimationFrame(raf);
    };
    focus(pickFocus());
  }, []);
  const optionsElement = optionsRef ?? null;
  useResizeObserver(() => [optionsElement], () => {
    if (!optionsElement) return;
    const height = optionsElement.scrollHeight;
    mutate(d => {
      d.optionsHeight = Math.max(d.optionsHeight, height);
    });
  });
  useEffect(() => {
    return () => {
      if (focusFrame !== undefined) cancelAnimationFrame(focusFrame);
      if (replied) return;
      questionCache.set(cacheKey, {
        tab: store.tab,
        answers: store.answers.map(a => a ? [...a] : []),
        custom: store.custom.map(s => s ?? ""),
        customOn: store.customOn.map(b => b ?? false)
      });
    };
  }, []);
  const fail = (err: Error) => showToast({
    title: language.t("common.requestFailed"),
    description: err.message
  });
  const replyMutation = useMutation({
    mutationFn: (answer: FormAnswer) => serverSDK.api.session.form.reply({
      sessionID: props.request.sessionID,
      formID: props.request.id,
      answer
    }),
    onMutate: () => {
      props.onSubmit();
    },
    onSuccess: () => {
      replied = true;
      questionCache.delete(cacheKey);
    },
    onError: fail
  });
  const rejectMutation = useMutation({
    mutationFn: () => serverSDK.api.session.form.cancel({
      sessionID: props.request.sessionID,
      formID: props.request.id
    }),
    onMutate: () => {
      props.onSubmit();
    },
    onSuccess: () => {
      replied = true;
      questionCache.delete(cacheKey);
    },
    onError: fail
  });
  const sending = useMemo(() => replyMutation.isPending || rejectMutation.isPending, []);
  const submitShortcut = () => IS_MAC ? "⌘⏎" : `${language.t("common.key.ctrl")}+⏎`;
  const backShortcut = () => IS_MAC ? "⌘[" : `${language.t("common.key.alt")}+←`;
  const reply = (answer: FormAnswer) => {
    if (sending) return;
    replyMutation.mutate(answer);
  };
  const reject = () => {
    if (sending) return;
    rejectMutation.mutate();
  };
  const submit = () => reply(Object.fromEntries(questions.flatMap((question, index) => {
    const answers = store.answers[index] ?? [];
    if (answers.length === 0) return [];
    return [[question.field.key, question.multiple ? answers : answers[0]]];
  })));
  const answered = (i: number) => {
    if ((store.answers[i]?.length ?? 0) > 0) return true;
    return store.customOn[i] === true && (store.custom[i] ?? "").trim().length > 0;
  };
  const picked = (answer: string) => store.answers[store.tab]?.includes(answer) ?? false;
  const pick = (answer: string) => {
    mutate(d => {
      d.answers[d.tab] = [answer];
    });
    mutate(d => {
      d.customOn[d.tab] = false;
    });
    mutate(d => {
      d.editing = false;
    });
  };
  const toggle = (answer: string) => {
    mutate(d => {
      const current = d.answers[d.tab] ?? [];
      d.answers[d.tab] = current.includes(answer)
        ? current.filter((item: string) => item !== answer)
        : [...current, answer];
    });
  };
  const customToggle = () => {
    if (sending) return;
    mutate(d => {
      d.focus = options.length;
    });
    if (!multi) {
      mutate(d => {
        d.customOn[d.tab] = true;
      });
      mutate(d => {
        d.editing = true;
      });
      customUpdate(input, true);
      customInput?.focus();
      return;
    }
    const next = !on;
    mutate(d => {
      d.customOn[d.tab] = next;
    });
    if (next) {
      mutate(d => {
        d.editing = true;
      });
      customUpdate(input, true);
      customInput?.focus();
      return;
    }
    const value = input.trim();
    if (value)
      mutate(d => {
        const current = d.answers[d.tab] ?? [];
        d.answers[d.tab] = current.filter((item: string) => item.trim() !== value);
      });
    mutate(d => {
      d.editing = false;
    });
    focus(options.length);
  };
  const move = (step: number) => {
    if (store.editing || sending) return;
    focus(store.focus + step);
  };
  const nav = (event: KeyboardEvent) => {
    if (event.defaultPrevented || event.isComposing || event.keyCode === 229) return;
    if (event.key === "Escape") {
      event.preventDefault();
      reject();
      return;
    }
    const previous = IS_MAC ? event.metaKey && !event.ctrlKey && !event.altKey && event.key === "[" : event.altKey && !event.ctrlKey && !event.metaKey && event.key === "ArrowLeft";
    if (previous) {
      if (event.repeat) return;
      event.preventDefault();
      back();
      return;
    }
    const mod = (event.metaKey || event.ctrlKey) && !event.altKey;
    if (mod && event.key === "Enter") {
      if (event.repeat) return;
      event.preventDefault();
      next();
      return;
    }
    const target = event.target instanceof HTMLElement ? event.target.closest('[data-slot="question-options"]') : undefined;
    if (store.editing) return;
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    if (/^[1-9]$/.test(event.key)) {
      if (event.repeat || store.minimized || sending) return;
      const index = Number(event.key) - 1;
      if (index >= count) return;
      event.preventDefault();
      if (index === options.length) {
        customToggle();
        return;
      }
      selectOption(index);
      focus(index);
      return;
    }
    if (!(target instanceof HTMLElement)) return;
    if (event.key === "ArrowDown" || event.key === "ArrowRight") {
      event.preventDefault();
      move(1);
      return;
    }
    if (event.key === "ArrowUp" || event.key === "ArrowLeft") {
      event.preventDefault();
      move(-1);
      return;
    }
    if (event.key === "Home") {
      event.preventDefault();
      focus(0);
      return;
    }
    if (event.key !== "End") return;
    event.preventDefault();
    focus(count - 1);
  };
  const selectOption = (optIndex: number) => {
    if (sending) return;
    const opt = options[optIndex];
    if (!opt) return;
    if (multi) {
      mutate(d => {
        d.editing = false;
      });
      toggle(opt.value);
      return;
    }
    pick(opt.value);
  };
  const commitCustom = () => {
    mutate(d => {
      d.editing = false;
    });
    customUpdate(input);
    focus(options.length);
  };
  const next = () => {
    if (sending) return;
    if (store.editing) commitCustom();
    if (store.tab >= total - 1) {
      submit();
      return;
    }
    jump(store.tab + 1);
  };
  const back = () => {
    if (sending || store.tab <= 0) return;
    jump(store.tab - 1);
  };
  const jump = (tab: number) => {
    if (sending || tab === store.tab) return;
    mutate(d => {
      d.tab = tab;
    });
    mutate(d => {
      d.editing = false;
    });
    if (detailsRef) detailsRef.scrollTop = 0;
    if (optionsRef) {
      optionsRef.scrollTop = 0;
      mutate(d => {
        d.optionsHeight = optionsRef!.scrollHeight;
      });
    }
    if (!store.minimized) focus(pickFocus(tab));
  };
  command.register("session.question.back", () => [{
    id: "session.question.back",
    title: language.t("ui.common.back"),
    keybind: IS_MAC ? "mod+[" : "alt+arrowleft",
    hidden: true,
    // Stay registered while sending so the shortcut does not fall through to history navigation.
    disabled: store.tab <= 0,
    when: () => store.tab > 0,
    onSelect: back
  }]);
  const minimize = () => {
    if (sending) return;
    if (optionsRef)
      mutate(d => {
        d.optionsHeight = optionsRef!.offsetHeight;
      });
    mutate(d => {
      d.editing = false;
    });
    mutate(d => {
      d.minimized = true;
    });
  };
  const restore = () => {
    if (sending) return;
    mutate(d => {
      d.minimized = false;
    });
    focus(pickFocus());
  };
  return <div data-component="session-question-dock" data-keyboard={store.keyboard} onPointerDown={() => mutate(d => {
    d.keyboard = false;
  })} onKeyDown={() => mutate(d => {
    d.keyboard = true;
  })}>
      <DockPrompt kind="question" ref={(el) => {
                root = el ?? undefined
              }} onKeyDown={(event) => nav(event.nativeEvent)} header={<>
            <div data-slot="question-header-top">
              <div data-slot="question-header-title">
                <bdi>{summary}</bdi>
              </div>
              <div data-slot="question-header-actions">
                {total > 1 && <div data-slot="question-progress">
                    {questions.map((_, i) => <button type="button" data-slot="question-progress-segment" data-active={i === store.tab} data-answered={answered(i)} disabled={sending} onClick={() => jump(i)} aria-label={language.t("ui.tool.questions.numbered", {
              number: i + 1
            })} aria-current={i === store.tab ? "step" : undefined}>
                        <span data-slot="question-progress-bar" aria-hidden="true" />
                      </button>)}
                  </div>}
                <IconButton icon={<Icon name="outline-chevron-down" size="normal" />} variant="ghost" size="large" disabled={sending} style={{
            transform: `rotate(${hidden * 180}deg)`
          }} onClick={store.minimized ? restore : minimize} aria-label={language.t(store.minimized ? "session.question.restore" : "session.question.minimize")} />
              </div>
            </div>
            <div data-slot="question-details" data-scrollable={!store.minimized || undefined} ref={(el) => {
                detailsRef = el ?? undefined
              }}>
              <div
                data-slot="question-text"
                style={
                  {
                    display: store.minimized ? "-webkit-box" : undefined,
                    WebkitLineClamp: store.minimized ? "2" : undefined,
                    WebkitBoxOrient: store.minimized ? "vertical" : undefined,
                    overflow: store.minimized ? "hidden" : undefined,
                  } as CSSProperties
                }
              >
                <bdi>
                  <LinkedText text={question?.question ?? ""} />
                </bdi>
              </div>
            </div>
          </>} footer={<>
            <Button variant="neutral" size="large" disabled={sending} onClick={reject} aria-keyshortcuts="Escape">
              {language.t("ui.common.dismiss")}
            </Button>
            <div data-slot="question-footer-actions">
              {!store.minimized && <div data-slot="question-footer-hint">
                  {language.t(multi ? "ui.question.classic.multiHint" : "ui.question.singleHint")}
                </div>}
              {store.tab > 0 && <Tooltip placement="top" value={<>
                      {language.t("ui.common.back")}
                      <span style={{
            opacity: 0.6
          }}>
                        {backShortcut()}
                      </span>
                    </>}>
                  <Button variant="neutral" size="large" disabled={sending} onClick={back} aria-keyshortcuts={IS_MAC ? "Meta+[" : "Alt+ArrowLeft"}>
                    {language.t("ui.common.back")}
                  </Button>
                </Tooltip>}
              <Tooltip placement="top" value={<>
                    {language.t(last ? "ui.common.submit" : "ui.common.next")}
                    <span style={{
            opacity: 0.6
          }}>
                      {submitShortcut()}
                    </span>
                  </>}>
                <Button variant="submit" size="large" disabled={sending} onClick={next} aria-label={language.t(last ? "ui.common.submit" : "ui.common.next")} aria-keyshortcuts="Meta+Enter Control+Enter">
                  <span data-slot="question-advance-labels" aria-hidden="true">
                    <span data-slot="question-advance-label" data-active={!last}>
                      {language.t("ui.common.next")}
                    </span>
                    <span data-slot="question-advance-label" data-active={last}>
                      {language.t("ui.common.submit")}
                    </span>
                  </span>
                </Button>
              </Tooltip>
            </div>
          </>}>
        <div ref={(el) => {
                optionsRef = el ?? undefined
              }} data-slot="question-options" data-scrollable role={multi ? "group" : "radiogroup"} aria-label={question?.question} inert={store.minimized} aria-hidden={store.minimized || optionsOff ? "true" : undefined} className={clsx({
        "pointer-events-none": hidden > 0.1
      })} style={{
        maxHeight: hidden > 0 ? `${Math.max(0, store.optionsHeight * (1 - hidden))}px` : undefined,
        opacity: `${Math.max(0, Math.min(1, 1 - hidden))}`,
        visibility: optionsOff ? "hidden" : "visible"
      }}>
          {options.map((opt, i) => <Option multi={multi} picked={picked(opt.value)} label={opt.label} description={opt.description} number={i + 1} disabled={sending} ref={el => optsRef[i] = el} onFocus={() => mutate(d => {
          d.focus = i;
        })} onClick={() => selectOption(i)} />)}

          <div data-slot="question-option" data-custom="true" data-picked={on} data-editing={store.editing} data-disabled={sending} onClick={event => {
          if (event.target !== event.currentTarget || sending) return;
          mutate(d => {
            d.focus = options.length;
          });
          mutate(d => {
            d.customOn[d.tab] = true;
          });
          mutate(d => {
            d.editing = true;
          });
          customUpdate(input, true);
          customInput?.focus();
        }}>
            <button
              type="button"
              ref={(element) => {
                customRef = element ?? undefined
              }}
              data-slot="question-custom-toggle" role={multi ? "checkbox" : "radio"} aria-checked={on} aria-label={customLabel()} aria-keyshortcuts={count <= 9 ? String(count) : undefined} disabled={sending} onFocus={() => mutate(d => {
            d.focus = options.length;
          })} onClick={customToggle}>
              <Mark multi={multi} picked={on} />
            </button>
            <TextInput ref={(el) => {
                customInput = el ?? undefined
              }} className="question-custom-field" dir="auto" aria-label={customLabel()} placeholder={customLabel()} value={input} disabled={sending} onFocus={() => {
            if (focusFrame !== undefined) cancelAnimationFrame(focusFrame);
            focusFrame = undefined;
            mutate(d => {
              d.focus = options.length;
            });
            mutate(d => {
              d.editing = true;
            });
          }} onClick={() => {
            mutate(d => {
              d.customOn[d.tab] = true;
            });
            customUpdate(input, true);
          }} onBlur={() => mutate(d => {
            d.editing = false;
          })} onKeyDown={e => {
            if (e.nativeEvent.isComposing || e.keyCode === 229) return;
            if (e.key === "Escape") {
              e.preventDefault();
              mutate(d => {
                d.editing = false;
              });
              focus(options.length);
              return;
            }
            if ((e.metaKey || e.ctrlKey) && !e.altKey) return;
            if (e.key !== "Enter") return;
            e.preventDefault();
            commitCustom();
          }} onInput={e => {
            mutate(d => {
              d.customOn[d.tab] = true;
            });
            customUpdate(e.currentTarget.value, true);
          }} />
            {count <= 9 && <Keybind keys={[String(count)]} variant={on ? "outline" : "neutral"} data-slot="question-option-shortcut" aria-hidden="true" />}
          </div>
        </div>
      </DockPrompt>
    </div>;
};
function bounds(el: Element | null | undefined): DOMRect | undefined {
  if (!el) return undefined;
  const rect = el.getBoundingClientRect();
  return rect.height >= 1 ? rect : bounds(el.parentElement);
}
