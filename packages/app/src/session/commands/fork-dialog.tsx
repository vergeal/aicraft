/** @jsxImportSource react */
import { Component } from "@aicraft/ui/react";
import { useParams } from "react-router"
import { useData } from "@/runtime/server/current"
import { useDialog } from "@aicraft/ui/context/dialog"
import { Dialog, DialogBody, DialogTitle, DialogTitleGroup } from "@aicraft/ui/dialog"
import { useFilteredList } from "@aicraft/ui/hooks"
import { Icon } from "@aicraft/ui/icon"
import { MenuScroll } from "@aicraft/ui/menu-scroll"
import { SelectionIndicator } from "@aicraft/ui/selection-indicator"
import { TextInput } from "@aicraft/ui/text-input"
import { useLanguage } from "@/runtime/i18n/language"
import { useSessionFork } from "@/session/fork"
import "@/shell/commands/dialog.css"
import "@/shell/palette-menu.css"
import "@/shell/search-list.css"
interface ForkableMessage {
  id: string
  text: string
  time: string
}
function formatTime(date: Date): string {
  return date.toLocaleTimeString(undefined, {
    timeStyle: "short",
  })
}
export const DialogFork: Component = () => {
  const params = useParams()
  const data = useData()
  const dialog = useDialog()
  const fork = useSessionFork()
  // 会话消息随事件陆续加载；冻结首渲染会让对话框永远列不出可回退的消息。
  const messages = ((): ForkableMessage[] => {
    const sessionID = params.id
    if (!sessionID) return []
    const msgs = data.session.message.list(sessionID)
    const result: ForkableMessage[] = []
    for (const message of msgs) {
      if (message.type !== "user" || !message.text) continue
      result.push({
        id: message.id,
        text: message.text.replace(/\n/g, " ").slice(0, 200),
        time: formatTime(new Date(message.time.created)),
      })
    }
    return result.reverse()
  })()
  const handleSelect = (messageID: string) => {
    const sessionID = params.id
    if (!sessionID) return
    void fork({
      sessionID,
      messageID,
    }).then((opened) => {
      if (opened) dialog.close()
    })
  }
  return <ForkDialog messages={messages} onSelect={handleSelect} />
}
export function ForkDialog(props: { messages: ForkableMessage[]; onSelect: (messageID: string) => void }) {
  const language = useLanguage()
  const select = (item: ForkableMessage | undefined) => {
    if (item) props.onSelect(item.id)
  }
  const list = useFilteredList({
    items: () => props.messages,
    key: (x) => x.id,
    filterKeys: ["text"],
    onSelect: select,
  })
  let resultsRef: HTMLDivElement | undefined
  let resultsList: HTMLDivElement | undefined
  const onKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    // The pointer leaving the rows clears the highlight, so Enter then forks from the newest match.
    if (event.key === "Enter" && !event.nativeEvent.isComposing && !list.active) {
      event.preventDefault()
      select(list.flat[0])
      return
    }
    list.onKeyDown(event.nativeEvent)
    const active = list.active
    if (!active) return
    resultsRef?.querySelector(`[data-option-key="${CSS.escape(active)}"]`)?.scrollIntoView({
      block: "nearest",
    })
  }
  return (
    <Dialog className="command-palette command-palette-compact fork-dialog" fit>
      <div className="sr-only">
        <DialogTitle>{language.t("command.session.fork")}</DialogTitle>
      </div>
      <DialogBody className="command-palette-body">
        <div className="palette-menu-search" data-slot="search-list-search">
          <TextInput
            type="search"
            appearance="base"
            className="!w-full"
            leadingIcon={<Icon name="magnifying-glass" />}
            value={list.filter}
            onInput={(event) => list.onInput(event.currentTarget.value)}
            onKeyDown={onKeyDown}
            placeholder={language.t("common.search.placeholder")}
            spellCheck={false}
            autoCorrect="off"
            autoComplete="off"
            autoCapitalize="off"
            autoFocus
            aria-label={language.t("common.search.placeholder")}
            showClearButton={!!list.filter}
            clearIcon="circle-xmark"
            clearLabel={language.t("common.clear")}
            onClearClick={() => list.clear()}
          />
        </div>
        <div className="fork-dialog-section">
          <DialogTitleGroup description={language.t("dialog.fork.description")} />
        </div>
        <MenuScroll
          className="min-h-0 flex-1"
          viewportClass="search-list-scroll"
          viewportRef={(el) => (resultsRef = el)}
        >
          {list.flat.length > 0 ? (
            <div
              ref={(element) => {
                resultsList = element ?? undefined
              }}
              role="listbox"
              className="search-list-results"
              data-slot="search-list-results"
            >
              <SelectionIndicator
                container={() => resultsList}
                selector={'[data-slot="search-list-row"][data-active]'}
                attribute="data-active"
              />
              {list.flat.map((item) => (
                <button
                  type="button"
                  role="option"
                  aria-selected={list.active === item.id}
                  data-option-key={item.id}
                  data-active={list.active === item.id ? "" : undefined}
                  data-slot="search-list-row"
                  className="search-list-row"
                  onMouseMove={() => list.setActive(item.id)}
                  onMouseLeave={() => list.setActive("")}
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={() => select(item)}
                >
                  <span className="search-list-row-text">
                    <span className="search-list-title" data-weight="regular" dir="auto">
                      {item.text}
                    </span>
                  </span>
                  <span className="search-list-trailing" dir="auto">
                    {item.time}
                  </span>
                </button>
              ))}
            </div>
          ) : (
            <div className="search-list-empty">
              {language.t(props.messages.length > 0 ? "dialog.fork.search.empty" : "dialog.fork.empty")}
            </div>
          )}
        </MenuScroll>
      </DialogBody>
    </Dialog>
  )
}
