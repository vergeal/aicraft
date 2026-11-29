/** @jsxImportSource react */
import { useEffect, useMemo, createElement, useState } from "react"
export const TextShimmer = <T extends ValidComponent = "span">(props: {
  text: string
  class?: string
  as?: T
  active?: boolean
  offset?: number
}) => {
  const text = useMemo(() => props.text ?? "", [])
  const active = useMemo(() => props.active ?? true, [])
  const offset = useMemo(() => props.offset ?? 0, [])
  const [run, setRun] = useState(active)
  const swap = 220
  let timer: ReturnType<typeof setTimeout> | undefined
  useEffect(() => {
    if (timer) {
      clearTimeout(timer)
      timer = undefined
    }
    if (active) {
      setRun(true)
      return
    }
    timer = setTimeout(() => {
      timer = undefined
      setRun(false)
    }, swap)
  }, [active])
  useEffect(() => {
    return () => {
      if (!timer) return
      clearTimeout(timer)
    }
  }, [])
  return createElement(
    props.as ?? "span",
    {
      "data-component": "text-shimmer",
      "data-active": active ? "true" : "false",
      class: props.class,
      "aria-label": text,
      style: {
        "--text-shimmer-swap": `${swap}ms`,
        "--text-shimmer-index": `${offset}`,
      },
    },
    <span data-slot="text-shimmer-char">
      <span data-slot="text-shimmer-char-base" aria-hidden="true">
        {text}
      </span>
      <span data-slot="text-shimmer-char-shimmer" data-run={run ? "true" : "false"} aria-hidden="true">
        {text}
        <span data-slot="text-shimmer-sweep">
          <span data-slot="text-shimmer-sweep-text">{text}</span>
        </span>
      </span>
    </span>,
  )
}
