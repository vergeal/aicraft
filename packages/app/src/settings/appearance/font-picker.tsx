import type * as React from "react";
/** @jsxImportSource react */
import { createPortal } from "react-dom";
import { useEffect, useMemo, useState, useRef } from "react";
import { Component } from "@aicraft/ui/react";
import { SelectionIndicator } from "@aicraft/ui/selection-indicator";
import { MenuScroll } from "@aicraft/ui/menu-scroll";
import { useLanguage } from "@/runtime/i18n/language";
import { usePlatform } from "@/runtime/platform/platform";
import { isMonospace, quoteFamily, systemFontFamilies, type FontOption } from "@/runtime/platform/fonts";
import { useStoreState } from "@/runtime/persistence/set-store";
import "./font-picker.css"
let pickers = 0;

/** One shared query: three pickers open in the same settings page, and the API answers once per permission. */
let families: Promise<string[]> | undefined;
const loadFamilies = (listSystemFonts?: () => Promise<readonly string[]>) => families ??= systemFontFamilies(listSystemFonts);

/** The first row: no family chosen, which resolves to the role's built-in stack. */
const DEFAULT_FAMILY = "";
type PickerOption = FontOption & {
  label?: string;
};

/** A searchable list of font families: the trigger shows the current face and the panel previews each option. */
export const FontPicker: Component<{
  action: string;
  label: string;
  value: string;
  family: string;
  /** Code rows list monospace faces before the rest. */
  monospaceFirst?: boolean;
  onSelect: (family: string) => void;
}> = props => {
  const language = useLanguage();
  const platform = usePlatform();

  // SAFETY: the panel anchors one vertical edge at a time; place() writes a number to `top` or to `bottom` and
  // resets the other to undefined.
  const [state, setState] = useStoreState({
    open: false,
    query: "",
    active: 0,
    top: undefined as number | undefined,
    bottom: undefined as number | undefined,
    left: 0,
    width: 0,
    maxHeight: 320
  });
  const [installed, setInstalled] = useState<string[] | undefined>(undefined);
  const listID = `font-picker-${++pickers}`;
  const trigger = useRef<HTMLButtonElement | null>(null);
  const panel = useRef<HTMLDivElement | null>(null);
  const list = useRef<HTMLDivElement | null>(null);
  const scroller = useRef<HTMLDivElement | null>(null);
  const search = useRef<HTMLInputElement | null>(null);
  const requested = useRef(false);

  // `system-ui` was the old picker's sentinel: the same "no family chosen" as an empty store.
  const currentFamily = () => {
    const value = props.value.trim();
    return value === "" || value === "system-ui" ? DEFAULT_FAMILY : value;
  };
  const currentLabel = () => currentFamily() === DEFAULT_FAMILY ? language.t("settings.appearance.font.default") : currentFamily();
  const available = useMemo(() => {
    const selected = currentFamily();
    const options: PickerOption[] = (installed ?? []).map(family => ({
      family,
      monospace: isMonospace(family)
    }));

    // A family chosen on another machine may not be installed here: keep it listed so it can be replaced.
    if (selected !== DEFAULT_FAMILY && !options.some(option => option.family === selected)) {
      options.unshift({
        family: selected,
        monospace: isMonospace(selected)
      });
    }
    const ordered = props.monospaceFirst ? [...options.filter(option => option.monospace), ...options.filter(option => !option.monospace)] : options;
    const system: PickerOption = {
      family: DEFAULT_FAMILY,
      monospace: false,
      label: language.t("settings.appearance.font.default")
    };
    return [system, ...ordered];
    // `props.value` is a dependency: the stored family decides whether the chosen but missing face stays listed,
    // and a picker opened again after a change would otherwise show the previous selection.
  }, [installed, props.value, props.monospaceFirst, language.locale]);
  useEffect(() => {
    if (!state.open || installed || requested.current) return;
    requested.current = true;
    void loadFamilies(platform.listSystemFonts).then(setInstalled);
  }, [state.open, installed, platform.listSystemFonts]);
  const options = useMemo(() => {
    const term = state.query.trim().toLowerCase();
    if (!term) return available;
    return available.filter(option => `${option.label ?? ""} ${option.family}`.toLowerCase().includes(term));
  }, [available]);
  const place = () => {
    if (!trigger.current) return;
    const box = trigger.current.getBoundingClientRect();
    const margin = 8;
    // The panel follows the trigger, but a short face name ("System") would leave a panel too narrow for the longer
    // families and their monospace badge, so it opens at a comfortable reading width and stops at the menu maximum.
    const maxWidth = Math.min(360, window.innerWidth - margin * 2);
    const width = Math.min(Math.max(box.width, 300), maxWidth);
    // The panel is wider than a short face name, so it grows from the trigger's end edge like the rows' selects do
    // (bottom-end) instead of starting at the trigger's start edge and sliding across the window.
    const anchor = getComputedStyle(trigger.current).direction === "rtl" ? box.left : box.right - width;
    const left = Math.max(margin, Math.min(anchor, window.innerWidth - width - margin));
    const below = window.innerHeight - box.bottom - margin;
    const above = box.top - margin;
    if (below < 180 && above > below) {
      setState({
        top: undefined,
        bottom: window.innerHeight - box.top + 6,
        left,
        width,
        maxHeight: Math.min(320, above)
      });
      return;
    }
    setState({
      top: box.bottom + 6,
      bottom: undefined,
      left,
      width,
      maxHeight: Math.min(320, below)
    });
  };
  const openPanel = () => {
    const family = currentFamily();
    const index = available.findIndex(option => option.family === family);
    setState({
      query: "",
      active: index === -1 ? 0 : index,
      open: true
    });
  };
  const close = (focus = true) => {
    setState({
      open: false,
      query: ""
    });
    if (focus) trigger.current?.focus();
  };
  const choose = (option: FontOption) => {
    props.onSelect(option.family);
    close();
  };
  useEffect(() => {
    if (!state.open) return;
    const index = state.active;
    // Arrow keys can move the cursor past the visible rows, so keep the active row inside the viewport.
    queueMicrotask(() => {
      if (state.active !== index) return;
      const option = list.current?.querySelector<HTMLElement>('[data-slot="font-picker-option"][data-active]');
      if (!option || !scroller.current) return;
      const row = option.getBoundingClientRect();
      const viewport = scroller.current.getBoundingClientRect();
      if (row.top < viewport.top) scroller.current.scrollTop -= viewport.top - row.top;else if (row.bottom > viewport.bottom) scroller.current.scrollTop += row.bottom - viewport.bottom;
    });
  }, [state.open, state.active]);
  useEffect(() => {
    if (!state.open) return;
    place();
    const reposition = () => place();
    window.addEventListener("resize", reposition);
    window.addEventListener("scroll", reposition, true);
    queueMicrotask(() => search.current?.focus());
    const dismiss = (event: PointerEvent) => {
      const target = event.target;
      if (!(target instanceof Node) || trigger.current?.contains(target) || panel.current?.contains(target)) return;
      close(false);
    };
    document.addEventListener("pointerdown", dismiss, true);
    return () => {
      window.removeEventListener("resize", reposition);
      window.removeEventListener("scroll", reposition, true);
      document.removeEventListener("pointerdown", dismiss, true);
    };
    // Only opening places the panel and installs the listeners; closing tears them down.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state.open]);
  const keydown = (event: React.KeyboardEvent) => {
    const items = options;
    if (event.key === "ArrowDown") {
      event.preventDefault();
      setState("active", index => items.length ? (index + 1) % items.length : 0);
      return;
    }
    if (event.key === "ArrowUp") {
      event.preventDefault();
      setState("active", index => items.length ? (index - 1 + items.length) % items.length : 0);
      return;
    }
    if (event.key === "Home") {
      event.preventDefault();
      setState("active", 0);
      return;
    }
    if (event.key === "End") {
      event.preventDefault();
      setState("active", Math.max(0, items.length - 1));
      return;
    }
    if (event.key === "Enter") {
      event.preventDefault();
      const option = items[state.active];
      if (option) choose(option);
      return;
    }
    if (event.key === "Escape") {
      event.preventDefault();
      close();
      return;
    }
    if (event.key === "Tab") close(false);
  };
  return <>
      <button ref={trigger} type="button" data-component="font-picker" data-action={props.action} data-expanded={state.open ? "" : undefined} aria-haspopup="listbox" aria-expanded={state.open} aria-label={props.label} onClick={() => state.open ? close() : openPanel()} onKeyDown={event => {
      if (event.key !== "ArrowDown" && event.key !== "Enter" && event.key !== " ") return;
      event.preventDefault();
      openPanel();
    }}>
        <span data-slot="font-picker-value" style={{
        fontFamily: props.family
      }}>
          {currentLabel()}
        </span>
        <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
          <path d="M11 9.5L8 6.5L5 9.5" stroke="currentColor" strokeWidth="1" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </button>

      {state.open && createPortal(<div ref={panel} data-slot="font-picker-panel" style={{
      top: state.top === undefined ? undefined : `${state.top}px`,
      bottom: state.bottom === undefined ? undefined : `${state.bottom}px`,
      left: `${state.left}px`,
      width: `${state.width}px`,
      maxHeight: `${state.maxHeight}px`
    }}>
            <input ref={search} data-slot="font-picker-search" role="combobox" aria-label={props.label} aria-expanded="true" aria-controls={listID} aria-activedescendant={options[state.active] ? `${listID}-${state.active}` : undefined} aria-autocomplete="list" value={state.query} placeholder={language.t("common.search.placeholder")} spellCheck={false} autoCorrect="off" autoComplete="off" autoCapitalize="off" onInput={event => setState({
        query: event.currentTarget.value,
        active: 0
      })} onKeyDown={keydown} />

            <MenuScroll viewportRef={(element) => { scroller.current = element }}>
              <div ref={list} data-slot="font-picker-list" id={listID} role="listbox" aria-label={props.label}>
                <SelectionIndicator container={() => list.current ?? undefined} selector={'[data-slot="font-picker-option"][data-active]'} attribute="data-active" />
                {options.map((option, index) => <div id={`${listID}-${index}`} role="option" aria-selected={option.family === currentFamily()} data-slot="font-picker-option" data-active={state.active === index ? "" : undefined} data-current={option.family === currentFamily() ? "" : undefined} data-monospace={option.monospace ? "" : undefined} style={{
            fontFamily: option.family === DEFAULT_FAMILY ? props.family : quoteFamily(option.family)
          }} onPointerDown={event => {
            event.preventDefault();
            choose(option);
          }} onPointerEnter={() => setState("active", index)}>
                    <span data-slot="font-picker-option-name">{option.label ?? option.family}</span>
                    {option.monospace && <span data-slot="font-picker-badge">{language.t("settings.appearance.font.monospace")}</span>}
                    {option.family === currentFamily() && <svg data-slot="font-picker-check" width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true">
                        <path d="M3.53564 8.17857L6.39279 11.75L12.4642 4.25" stroke="currentColor" strokeWidth="1" strokeLinecap="round" strokeLinejoin="round" />
                      </svg>}
                  </div>)}
                {options.length === 0 && <div data-slot="font-picker-empty">{language.t("palette.empty")}</div>}
              </div>
            </MenuScroll>
          </div>, document.body)}
    </>;
};
