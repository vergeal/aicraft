/** @jsxImportSource react */
import { useMemo } from "react"
import { AnimatedNumber } from "@aicraft/ui/animated-number"
import { pluralCategory, pluralKey, useI18n, type UiI18nPluralKey } from "@aicraft/ui/context/i18n"
function split(text: string) {
  const match = /{{\s*count\s*}}/.exec(text)
  if (!match)
    return {
      before: "",
      after: text,
    }
  if (match.index === undefined)
    return {
      before: "",
      after: text,
    }
  return {
    before: text.slice(0, match.index),
    after: text.slice(match.index + match[0].length),
  }
}
function common(one: string, other: string) {
  const a = Array.from(one)
  const b = Array.from(other)
  let i = 0
  while (i < a.length && i < b.length && a[i] === b[i]) i++
  return {
    stem: a.slice(0, i).join(""),
    one: a.slice(i).join(""),
    other: b.slice(i).join(""),
  }
}
export function AnimatedCountLabel(props: { count: number; plural: UiI18nPluralKey; class?: string }) {
  const i18n = useI18n()
  const category = useMemo(() => pluralCategory(i18n.locale(), Math.round(props.count)), [i18n, props.count])
  const form = (category: ReturnType<typeof pluralCategory>) =>
    i18n.pluralForm?.(props.plural, category) ?? (i18n.t as (key: string) => string)(pluralKey(props.plural, category))
  const one = useMemo(() => split(form("one")), [category])
  const other = useMemo(() => split(form("other")), [category])
  const active = useMemo(() => split(form(category)), [category])
  const suffix = useMemo(() => common(one.after, other.after), [one, other])
  const splitSuffix = useMemo(
    () =>
      (category === "one" || category === "other") &&
      one.before === other.before &&
      (one.after.startsWith(other.after) || other.after.startsWith(one.after)),
    [category, one, other],
  )
  const before = useMemo(() => (splitSuffix ? one.before : active.before), [splitSuffix, one, active])
  const stem = useMemo(() => (splitSuffix ? suffix.stem : active.after), [splitSuffix, suffix, active])
  const tail = useMemo(() => {
    if (!splitSuffix) return ""
    if (category === "one") return suffix.one
    return suffix.other
  }, [splitSuffix, category, suffix])
  const showTail = useMemo(() => splitSuffix && tail.length > 0, [splitSuffix, tail])
  return (
    <span data-component="tool-count-label" className={props.class}>
      <span data-slot="tool-count-label-before">{before}</span>
      <AnimatedNumber value={props.count} />
      <span data-slot="tool-count-label-word">
        <span data-slot="tool-count-label-stem">{stem}</span>
        <span data-slot="tool-count-label-suffix" data-active={showTail ? "true" : "false"}>
          <span data-slot="tool-count-label-suffix-inner">{tail}</span>
        </span>
      </span>
    </span>
  )
}
