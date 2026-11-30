/** @jsxImportSource react */
import { clsx } from "clsx"
import { useMemo } from "react"
import "./diff-changes.css"
export function DiffChanges(props: {
  class?: string
  appearance?: "standard" | "compact"
  changes:
    | {
        additions: number
        deletions: number
      }
    | {
        additions: number
        deletions: number
      }[]
}) {
  const additions = useMemo(
    () =>
      Array.isArray(props.changes)
        ? props.changes.reduce((acc, diff) => acc + (diff.additions ?? 0), 0)
        : props.changes.additions,
    [],
  )
  const deletions = useMemo(
    () =>
      Array.isArray(props.changes)
        ? props.changes.reduce((acc, diff) => acc + (diff.deletions ?? 0), 0)
        : props.changes.deletions,
    [],
  )
  const total = useMemo(() => (additions ?? 0) + (deletions ?? 0), [additions, deletions])
  return (
    total > 0 && (
      <div
        data-component="diff-changes"
        data-appearance={props.appearance ?? "compact"}
        className={clsx({
          [props.class ?? ""]: true,
        })}
      >
        <span data-slot="diff-changes-additions">{`+${additions}`}</span>
        <span data-slot="diff-changes-deletions">{`-${deletions}`}</span>
      </div>
    )
  )
}
