/** @jsxImportSource react */
import { useEffect, useRef, useState } from "react"
import { useResizeObserver } from "@aicraft/ui/react"
import { Button } from "@aicraft/ui/button"
import { useLanguage } from "@/runtime/i18n/language"

export function SettingsSearchEmpty(props: { query: string; onClear?: () => void }) {
  const language = useLanguage()
  const [query, setQuery] = useState(props.query)
  const container = useRef<HTMLDivElement>(null)
  const measure = useRef<HTMLSpanElement>(null)

  const text = (value: string) => language.t("settings.search.empty.query", { query: value })

  // The panel shows as much of the quoted query as fits on one line, so the
  // truncation is measured rather than left to the browser's ellipsis: the
  // quote marks and the surrounding sentence stay readable.
  useEffect(() => {
    const host = container.current
    const probe = measure.current
    if (!host || !probe) return
    const style = getComputedStyle(host)
    probe.textContent = language.t("settings.search.empty", { query: "" })
    const width =
      host.clientWidth -
      parseFloat(style.paddingInlineStart) -
      parseFloat(style.paddingInlineEnd) -
      probe.getBoundingClientRect().width
    const fits = (value: string) => {
      probe.textContent = text(value)
      return probe.getBoundingClientRect().width <= width
    }
    if (fits(props.query)) {
      setQuery(props.query)
      return
    }
    const characters = Array.from(
      new Intl.Segmenter(undefined, { granularity: "grapheme" }).segment(props.query),
      (item) => item.segment,
    )
    let start = 0
    let end = characters.length
    while (start < end) {
      const middle = Math.ceil((start + end) / 2)
      if (fits(`${characters.slice(0, middle).join("").trimEnd()}…`)) {
        start = middle
        continue
      }
      end = middle - 1
    }
    setQuery(`${characters.slice(0, start).join("").trimEnd()}…`)
  }, [props.query, language])

  // The measuring text also observes font changes that do not resize the available space.
  useResizeObserver(() => [container.current, measure.current], () => {
    const probe = measure.current
    if (!probe) return
    probe.textContent = text(props.query)
  })

  return (
    <>
      <div className="settings-search-empty-panel">
        <div
          ref={container}
          className="settings-search-empty"
          role="status"
          aria-label={language.t("settings.search.empty", { query: text(props.query) })}
        >
          {language.rich("settings.search.empty", {
            query: (
              <span className="settings-search-empty-quoted">
                <bdi dir="auto">{text(query)}</bdi>
              </span>
            ),
          })}
        </div>
        {props.onClear && (
          <Button size="small" variant="neutral" onClick={props.onClear}>
            {language.t("settings.search.clear")}
          </Button>
        )}
      </div>
      <span className="settings-search-empty-measure" aria-hidden="true">
        <span ref={measure} dir="auto" />
      </span>
    </>
  )
}
