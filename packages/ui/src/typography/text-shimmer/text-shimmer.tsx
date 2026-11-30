/** @jsxImportSource react */
import { createElement, useEffect, useRef, useState } from "react"
import "./text-shimmer.css"
export const TextShimmer = <T extends "span" | "div" | "p" = "span">(props: {
  text: string
  className?: string
  as?: T
  active?: boolean
  offset?: number
}) => {
  const active = props.active ?? true
  const text = props.text
  const offset = props.offset ?? 0
  const [run, setRun] = useState(active)
  const swap = 220
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  useEffect(() => {
    if (timer.current) clearTimeout(timer.current)
    if (active) {
      setRun(true)
      return
    }
    timer.current = setTimeout(() => setRun(false), swap)
    return () => clearTimeout(timer.current)
  }, [active])
  return createElement(
    props.as ?? "span",
    {
      "data-component": "text-shimmer",
      "data-active": active ? "true" : "false",
      className: props.className,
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
