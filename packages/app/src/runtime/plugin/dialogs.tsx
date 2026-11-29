/** @jsxImportSource react */
import { useMemo } from "react"
import { createStore } from "@aicraft/ui/react"
import fuzzysort from "fuzzysort"
import type { AlertOptions, ConfirmOptions, PromptOptions, SelectOptions } from "@aicraft/aix/gui"
import { Button } from "@aicraft/ui/button"
import { ConfirmDialog } from "@aicraft/ui/confirm-dialog"
import { Dialog, DialogBody, DialogFooter, DialogHeader, DialogTitle, DialogTitleGroup } from "@aicraft/ui/dialog"
import { SearchHighlight, SearchList } from "@aicraft/ui/search-list"
import { TextInput } from "@aicraft/ui/text-input"
import { useLanguage } from "@/runtime/i18n/language"
// The dialogs behind `Dialogs.confirm`, `alert`, `prompt` and `select`. Each answers through `done`; the host closes
// the dialog and settles the plugin's promise.

/** `Dialogs.confirm`: the app's shared confirmation sheet, so it matches every other destructive action. */
export function PluginConfirmDialog(props: { options: ConfirmOptions; done: (confirmed: boolean) => void }) {
  const language = useLanguage()
  return (
    <ConfirmDialog
      title={props.options.title}
      description={props.options.description}
      tone={props.options.danger ? "danger" : "default"}
      cancelLabel={props.options.cancel ?? language.t("common.cancel")}
      confirmLabel={props.options.confirm ?? language.t("ui.common.confirm")}
      onCancel={() => props.done(false)}
      onConfirm={() => props.done(true)}
    />
  )
}
export function PluginAlertDialog(props: { options: AlertOptions; done: () => void }) {
  const language = useLanguage()
  return (
    <Dialog fit>
      <DialogHeader hideClose>
        <DialogTitleGroup title={props.options.title} description={props.options.description} />
      </DialogHeader>
      <DialogFooter>
        <Button variant="submit" autoFocus onClick={() => props.done()}>
          {props.options.ok ?? language.t("common.ok")}
        </Button>
      </DialogFooter>
    </Dialog>
  )
}

/** `Dialogs.prompt`: one text field. Submitting needs a value, so the dialog never answers with "". */
export function PluginPromptDialog(props: { options: PromptOptions; done: (value: string | undefined) => void }) {
  const language = useLanguage()
  const [store, setStore] = createStore({
    value: props.options.value ?? "",
    selected: false,
  })
  return (
    <Dialog fit>
      <DialogHeader hideClose>
        <DialogTitleGroup title={props.options.title} description={props.options.description} />
      </DialogHeader>
      <form
        className="contents"
        onSubmit={(event) => {
          event.preventDefault()
          if (store.value) props.done(store.value)
        }}
      >
        <DialogBody>
          <TextInput
            type={props.options.secret ? "password" : "text"}
            appearance="large"
            className="!w-full self-stretch"
            value={store.value}
            placeholder={props.options.placeholder}
            aria-label={props.options.title}
            autoFocus
            autoComplete="off"
            spellCheck={false}
            // The initial text is selected once, so typing replaces it.
            onFocus={(event) => {
              if (store.selected) return
              setStore("selected", true)
              event.currentTarget.select()
            }}
            onInput={(event) => setStore("value", event.currentTarget.value)}
          />
        </DialogBody>
        <DialogFooter>
          <Button type="button" variant="neutral" onClick={() => props.done(undefined)}>
            {language.t("common.cancel")}
          </Button>
          <Button type="submit" variant="submit" disabled={!store.value}>
            {props.options.submit ?? language.t("common.submit")}
          </Button>
        </DialogFooter>
      </form>
    </Dialog>
  )
}

/** `Dialogs.select`: a searchable list in the command palette's dialog. Rows are keyed by their index. */
export function PluginSelectDialog<T>(props: { options: SelectOptions<T>; done: (value: T | undefined) => void }) {
  const language = useLanguage()
  const [store, setStore] = createStore({
    query: "",
  })
  const rows = useMemo(
    () =>
      props.options.options.map((option, index) => ({
        key: String(index),
        option,
        title: option.title,
        description: option.description ?? "",
      })),
    [],
  )
  const results = useMemo(() => {
    const query = store.query.trim()
    if (!query) return rows
    return fuzzysort
      .go(query, rows, {
        keys: ["title", "description"],
      })
      .map((result) => result.obj)
  }, [rows])
  return (
    <Dialog className="command-palette command-palette-compact" size="large" fit>
      <div className="sr-only">
        <DialogTitle>{props.options.title}</DialogTitle>
      </div>
      <DialogBody flush className="command-palette-body">
        <SearchList
          query={store.query}
          onQuery={(query) => setStore("query", query)}
          placeholder={props.options.placeholder ?? language.t("common.search.placeholder")}
          label={props.options.title}
          items={results}
          key={(row) => row.key}
          section={(row) => row.option.group ?? ""}
          header={(row) => row.option.group || undefined}
          empty={language.t("palette.empty")}
          ref={(handle) => {
            const current = rows.find((row) => row.option.value === props.options.current)
            if (current) handle.setActive(current.key)
          }}
          onSelect={(row) => props.done(row.option.value)}
          onClose={() => props.done(undefined)}
        >
          {(row, attrs) => (
            <button type="button" className="command-palette-row group" data-size="compact" {...attrs}>
              <div className="command-palette-row-main">
                <div className="command-palette-row-text">
                  <span className="command-palette-title palette-menu-title" dir="auto">
                    <SearchHighlight text={row().title} />
                  </span>
                  {row().description && (
                    <span className="command-palette-description" dir="auto">
                      <SearchHighlight text={row().description} />
                    </span>
                  )}
                </div>
              </div>
            </button>
          )}
        </SearchList>
      </DialogBody>
    </Dialog>
  )
}
