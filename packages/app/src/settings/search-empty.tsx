/** @jsxImportSource react */
import { useEffect } from "react"
import { createStore } from "@aicraft/ui/react"
import { Button } from "@aicraft/ui/button"
import { useLanguage } from "@/runtime/i18n/language"
export function SettingsSearchEmpty(props: { query: string; onClear?: () => void }) {
  const language = useLanguage()
  const [state, setState] = createStore({
    query: props.query,
  })
  let container: HTMLDivElement | undefined
  let measure: HTMLSpanElement | undefined
  const text = (query: string) =>
    language.t("settings.search.empty.query", {
      query,
    })
  const update = () => {
    if (!container || !measure) return
    const style = getComputedStyle(container)
    measure.textContent = language.t("settings.search.empty", {
      query: "",
    })

    // Measure the available query space independently of its current truncated text.
    const width =
      container.clientWidth -
      parseFloat(style.paddingInlineStart) -
      parseFloat(style.paddingInlineEnd) -
      measure.getBoundingClientRect().width
    const fits = (query: string) => {
      measure!.textContent = text(query)
      return measure!.getBoundingClientRect().width <= width
    }
    if (fits(props.query)) {
      setState("query", props.query)
      return
    }
    const characters = Array.from(
      new Intl.Segmenter(undefined, {
        granularity: "grapheme",
      }).segment(props.query),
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
    setState("query", `${characters.slice(0, start).join("").trimEnd()}…`)
  }
  useEffect(update)
  useEffect(() => {
    if (!container || !measure) return
    // The measuring text also observes font changes that do not resize the available space.
    createResizeObserver([container, measure], update)
  }, [])
  return (
    <>
      <div className="settings-search-empty-panel">
        <div
          ref={container}
          className="settings-search-empty"
          role="status"
          aria-label={language.t("settings.search.empty", {
            query: text(props.query),
          })}
        >
          {language.rich("settings.search.empty", {
            query: (
              <span className="settings-search-empty-quoted">
                <bdi dir="auto">{text(state.query)}</bdi>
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
