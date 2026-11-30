import { produce } from "immer";
/** @jsxImportSource react */
import { InlineInput } from "@aicraft/ui/inline-input";
import { useEffect, useState, useRef } from "react";
import { useLanguage } from "@/runtime/i18n/language";
export function AccountNameInput(props: {
  value: string;
  className?: string;
  onSave: (label: string) => Promise<boolean>;
  onClose: () => void;
}) {
  const language = useLanguage();
  const [store, setStore] = useState({
    draft: props.value,
    saving: false,
    cancelled: false
  });
  const input = useRef<HTMLInputElement | null>(null);

  // Waits a frame so a closing menu's focus restore cannot pull focus back out of the field.
  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      input.current?.focus();
      input.current?.select();
    });
    return () => cancelAnimationFrame(frame);
  }, []);
  const save = async () => {
    const label = store.draft.trim();
    if (!label || label === props.value) return props.onClose();
    setStore(__prev => produce(__prev, d => {
      d.saving = true;
    }));
    if (await props.onSave(label)) return props.onClose();
    setStore(__prev => produce(__prev, d => {
      d.saving = false;
    }));
    requestAnimationFrame(() => input.current?.focus());
  };
  return <InlineInput ref={input} aria-label={language.t("settings.providers.account.name")} dir="auto" value={store.draft} disabled={store.saving} className={`field-sizing-content rounded-[6px] px-1 py-1 ${props.className ?? ""}`} style={{
    "--inline-input-shadow": "none",
    textAlign: "start"
  } as React.CSSProperties} onInput={event => setStore(__prev => produce(__prev, d => {
    d.draft = event.currentTarget.value;
  }))} data-owns-escape onKeyDown={event => {
    event.stopPropagation();
    if (event.nativeEvent.isComposing || event.keyCode === 229) return;
    if (event.key === "Enter") {
      event.preventDefault();
      void save();
      return;
    }
    if (event.key !== "Escape") return;
    event.preventDefault();
    setStore(__prev => produce(__prev, d => {
      d.cancelled = true;
    }));
    props.onClose();
  }}
  // Like session title editing, clicking away keeps the typed name.
  onBlur={() => {
    if (!store.saving && !store.cancelled) void save();
  }} />;
}