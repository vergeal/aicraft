/** @jsxImportSource react */
/** Placeholder rows for a list that is still loading, shaped like the rows it replaces. */
export function ExploreSkeleton(props: { rows?: number }) {
  return (
    <div className="explore-skeleton" role="status" aria-busy="true">
      {Array.from({
        length: props.rows ?? 4,
      }).map(() => (
        <div className="explore-skeleton-row" />
      ))}
    </div>
  )
}
