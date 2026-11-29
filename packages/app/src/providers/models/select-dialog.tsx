/** @jsxImportSource react */
import { clsx } from "clsx"
import * as Popover from "@radix-ui/react-popover"
import { ComponentProps, JSX, Suspense, lazy, useEffect, useMemo } from "react"
import { Component } from "@aicraft/ui/react"
import { createStore } from "@aicraft/ui/react"
import { useLocal, type ModelSelection } from "@/providers/models/selection"
import { isFreeModel } from "@/providers/models/models"
import { useDialog } from "@aicraft/ui/context/dialog"
import { popularProviders } from "@/providers/catalog/providers"
import { Button } from "@aicraft/ui/button"
import { Badge } from "@aicraft/ui/badge"
import { Dialog, DialogBody, DialogTitle } from "@aicraft/ui/dialog"
import { Icon } from "@aicraft/ui/icon"
import { IconButton } from "@aicraft/ui/icon-button"
import { SearchHighlight, SearchList, type SearchListHandle, type SearchListRow } from "@aicraft/ui/search-list"
import { SelectionIndicator } from "@aicraft/ui/selection-indicator"
import { Tooltip } from "@aicraft/ui/tooltip"
import { TextInput } from "@aicraft/ui/text-input"
import { useLanguage } from "@/runtime/i18n/language"
import { ExternalLink } from "@/runtime/platform/external-link"
import { useData } from "@/runtime/server/current"
import { useWorkspaceLocation } from "@/workspaces/location"
import { createModelUsage, ModelUsageTag } from "@/usage/model"
import { matchKeybind, parseKeybind } from "@/shell/commands/command"
import { matchesModelSearch } from "./search"
import { SettingsList } from "@/settings/list"
import {
  CONSOLE_GROUP_KEY,
  consoleModelGroup,
  ProviderModelIcon,
  ProviderModelSections,
} from "@/providers/models/provider-group"
import { consoleProviderName } from "@/providers/catalog/console"
const MobilePanelDrawer = lazy(async () => {
  const { MobilePanelDrawer } = await import("@/shell/mobile-panel-drawer")
  return {
    default: MobilePanelDrawer,
  }
})
type ModelState = ModelSelection
type ModelItem = ReturnType<ModelState["list"]>[number]
const favoriteKeybind = parseKeybind("mod+f")
const modelKey = (model: ModelItem) => `${model.provider.id}:${model.id}`
const sortModelGroups = (
  a: {
    category: string
    items: ModelItem[]
  },
  b: {
    category: string
    items: ModelItem[]
  },
) => {
  const aIndex = popularProviders.indexOf(a.category)
  const bIndex = popularProviders.indexOf(b.category)
  const aPopular = aIndex >= 0
  const bPopular = bIndex >= 0
  if (aPopular && !bPopular) return -1
  if (!aPopular && bPopular) return 1
  if (aPopular && bPopular) return aIndex - bIndex
  return a.items[0].provider.name.localeCompare(b.items[0].provider.name)
}
export const ModelList: Component<{
  mobile?: boolean
  open?: boolean
  provider?: string
  onSelect: () => void
  model?: ModelState
}> = (props) => {
  const language = useLanguage()
  const usage = createModelUsage({
    refresh: true,
  })
  const controller = createModelSelectorController({
    model: props.model,
    provider: () => props.provider,
    onSelect: props.onSelect,
  })
  const [store, setStore] = createStore<{
    search: string
    active: string
    collapsed: Record<string, boolean>
  }>({
    search: "",
    active: "",
    collapsed: {},
  })
  const models = useMemo(() => controller.models(store.search), [])
  const modelGroups = useMemo(() => controller.groups(models), [models])
  const managed = useMemo(() => consoleModelGroup(controller.all()), [])
  const expanded = (provider: string) => store.search.length > 0 || !store.collapsed[provider]
  const managedIDs = useMemo(() => new Set(managed?.providers.map((provider) => provider.id) ?? []), [managed])

  // Rows in display order: ProviderModelSections nests every managed provider at the first one's position.
  const visibleModels = () => {
    const groups = modelGroups
    const first = groups.findIndex((group) => managedIDs.has(group.category))
    return groups.flatMap((group, index) => {
      if (!managedIDs.has(group.category)) return expanded(group.category) ? group.items : []
      if (index !== first || !expanded(CONSOLE_GROUP_KEY)) return []
      return groups
        .filter((item) => managedIDs.has(item.category) && expanded(item.category))
        .flatMap((item) => item.items)
    })
  }
  let scrollRef: HTMLDivElement | undefined
  const setSearch = (value: string) => {
    setStore("search", value)
    const first = visibleModels()[0]
    setStore("active", first ? modelKey(first) : "")
  }
  useEffect(
    on(
      () => props.open,
      (open) => {
        if (!open) return
        setSearch("")
        scrollRef?.scrollTo(0, 0)
      },
    ),
  )
  const moveActive = (delta: number) => {
    const keys = visibleModels().map(modelKey)
    if (keys.length === 0) return
    const index = keys.indexOf(store.active)
    const start = index === -1 ? (delta > 0 ? -1 : 0) : index
    setStore("active", keys[(start + delta + keys.length) % keys.length])
    queueMicrotask(() => {
      scrollRef?.querySelector<HTMLElement>(`[data-option-key="${CSS.escape(store.active)}"]`)?.scrollIntoView({
        block: "nearest",
      })
    })
  }
  const selectActive = () => {
    const item = visibleModels().find((item) => modelKey(item) === store.active)
    if (item) controller.select(item)
  }
  function ModelRows(props: { items: ModelItem[] }) {
    return (
      <SettingsList variant="catalog">
        {props.items.map((item) => (
          <button
            type="button"
            data-component="settings-row"
            data-option-key={modelKey(item)}
            data-active={store.active === modelKey(item) ? "" : undefined}
            aria-pressed={controller.current() === modelKey(item)}
            className="-mx-4 w-[calc(100%+32px)] rounded-lg px-4 text-start focus-visible:outline-none"
            onMouseEnter={() => setStore("active", modelKey(item))}
            onMouseLeave={() => setStore("active", "")}
            onClick={() => controller.select(item)}
          >
            <div data-slot="settings-row-copy">
              <div data-slot="settings-row-title" className="flex items-center gap-2">
                <span className="min-w-0 truncate">{item.name}</span>
                {isFreeModel(item) && <Badge className="shrink-0">{language.t("model.tag.free")}</Badge>}
                {item.latest && <Badge className="shrink-0">{language.t("model.tag.latest")}</Badge>}
                {usage(item) && <ModelUsageTag usage={usage(item)} />}
              </div>
            </div>
            <div data-slot="settings-row-control" className="size-4">
              {controller.current() === modelKey(item) && (
                <Icon name="check" size="small" className="shrink-0 text-v2-icon-icon-base" />
              )}
            </div>
          </button>
        ))}
      </SettingsList>
    )
  }
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div
        data-slot="model-selector-search"
        className="shrink-0 pt-px pb-3"
        className={clsx({
          "px-4": !props.mobile,
        })}
      >
        <TextInput
          type="search"
          appearance="base"
          className="!w-full self-stretch"
          placeholder={language.t("dialog.model.search.placeholder")}
          value={store.search}
          autoFocus={!props.mobile}
          spellCheck={false}
          autocorrect="off"
          autoComplete="off"
          autocapitalize="off"
          onInput={(event) => setSearch(event.currentTarget.value)}
          onKeyDown={(event) => {
            if (event.altKey || event.metaKey) return
            if (event.key === "ArrowDown") {
              event.preventDefault()
              moveActive(1)
              return
            }
            if (event.key === "ArrowUp") {
              event.preventDefault()
              moveActive(-1)
              return
            }
            if (event.key === "Enter" && !event.isComposing) {
              event.preventDefault()
              selectActive()
            }
          }}
          aria-label={language.t("dialog.model.search.placeholder")}
          showClearButton={!!store.search}
          clearIcon="circle-xmark"
          clearLabel={language.t("common.clear")}
          onClearClick={() => setSearch("")}
        />
      </div>
      <div
        data-slot="model-selector-results"
        className="relative min-h-0"
        className={clsx({
          "flex-1": !props.mobile,
        })}
      >
        <div
          ref={(element) => (scrollRef = element)}
          className="settings-panel settings-models pt-1 pb-4"
          className={clsx({
            "h-full px-4": !props.mobile,
            "max-h-[min(360px,40dvh)]": props.mobile,
          })}
        >
          <SelectionIndicator
            container={() => scrollRef}
            selector={'[data-component="settings-row"][data-option-key][data-active]'}
            attribute="data-active"
          />
          {models.length > 0 ? (
            <ProviderModelSections
              groups={modelGroups}
              managed={managed}
              expanded={expanded}
              disabled={store.search.length > 0}
              onExpandedChange={(key, value) => setStore("collapsed", key, !value)}
              rows={(items) => <ModelRows items={items} />}
            />
          ) : (
            <div className="settings-models-status">{language.t("dialog.model.empty")}</div>
          )}
        </div>
      </div>
    </div>
  )
}
type ModelSelectorTriggerProps = Omit<ComponentProps<typeof Popover.Trigger>, "as" | "ref">
type ModelSelectorTrigger = (props: ModelSelectorTriggerProps) => JSX.Element

// Phones pick models from a drawer; wider screens use DialogSelectModel.
export function ModelSelectorDrawer(props: {
  provider?: string
  model?: ModelState
  trigger: ModelSelectorTrigger
  onClose?: () => void
}) {
  const dialog = useDialog()
  const location = useWorkspaceLocation()
  const controller = createModelSelectorController({
    model: props.model,
    provider: () => props.provider,
    onSelect: () => props.onClose?.(),
  })
  const chatgptPlan = createChatgptPlan(controller.current)
  const manage = async () => {
    const { DialogManageModels } = await import("./manage")
    void dialog.show(() => <DialogManageModels />)
  }
  const connect = async () => {
    const { DialogConnectProvider } = await import("@/providers/connect/dialog")
    void dialog.show(() => <DialogConnectProvider directory={location().directory} selection={props.model} />)
  }
  return (
    <ModelDrawer
      trigger={props.trigger}
      onManage={manage}
      model={props.model}
      provider={props.provider}
      onConnect={connect}
      chatgptPlan={chatgptPlan()}
      onClose={() => props.onClose?.()}
    />
  )
}
function ModelDrawer(props: {
  trigger: ModelSelectorTrigger
  model?: ModelState
  provider?: string
  chatgptPlan?: boolean
  onClose: () => void
  onManage: () => void
  onConnect?: () => void
}) {
  const language = useLanguage()
  const [store, setStore] = createStore<{
    open: boolean
    loaded: boolean
    restoreTrigger: boolean
    action?: "select" | "manage" | "connect"
  }>({
    open: false,
    loaded: false,
    restoreTrigger: true,
  })
  let trigger: HTMLDivElement | undefined
  let content: HTMLDivElement | undefined
  return (
    <>
      <div ref={trigger} className="min-w-0">
        {props.trigger({
          "aria-haspopup": "dialog",
          get "aria-expanded"() {
            return store.open
          },
          onClick: () =>
            setStore({
              open: true,
              loaded: true,
              restoreTrigger: true,
            }),
        })}
      </div>
      {store.loaded && (
        <Suspense>
          <MobilePanelDrawer
            hideHeader
            title={language.t("dialog.model.select.title")}
            open={store.open}
            onOpenChange={(open) => setStore("open", open)}
            initialFocus={() => content}
            returnFocus={() => trigger?.querySelector("button") ?? undefined}
            onFinalFocus={(event) => {
              if (!store.restoreTrigger) event.preventDefault()
            }}
            onContentPresentChange={(present) => {
              if (present) return
              const action = store.action
              setStore("action", undefined)
              if (action === "manage") {
                props.onManage()
                return
              }
              if (action === "connect") {
                props.onConnect?.()
                return
              }
              if (action === "select") queueMicrotask(props.onClose)
            }}
          >
            <div
              ref={content}
              tabIndex={-1}
              data-slot="model-selector-drawer"
              className="flex min-h-0 flex-col gap-2 outline-none"
            >
              <div className="flex min-h-0 flex-col">
                <ModelList
                  mobile
                  open={store.open}
                  model={props.model}
                  provider={props.provider}
                  onSelect={() =>
                    setStore({
                      open: false,
                      action: "select",
                      restoreTrigger: false,
                    })
                  }
                />
              </div>
              <div data-slot="model-selector-actions" className="flex flex-col gap-2">
                <Button
                  variant="ghost"
                  className="w-full !h-10 !justify-start"
                  icon="outline-sliders"
                  onClick={() =>
                    setStore({
                      open: false,
                      action: "manage",
                      restoreTrigger: false,
                    })
                  }
                >
                  {language.t("dialog.model.manage")}
                </Button>
                {props.onConnect && (
                  <Button
                    variant="ghost"
                    className="w-full !h-10 !justify-start"
                    icon="plus"
                    onClick={() =>
                      setStore({
                        open: false,
                        action: "connect",
                        restoreTrigger: false,
                      })
                    }
                  >
                    {language.t("command.provider.connect")}
                  </Button>
                )}
                {props.chatgptPlan && (
                  <div className="flex min-h-10 items-center gap-2 border-t border-v2-border-border-muted px-3 py-2 text-[15px] leading-5 text-v2-text-text-base">
                    <ProviderModelIcon
                      provider={{
                        id: "openai",
                        name: "OpenAI",
                      }}
                      className="shrink-0"
                    />
                    <span className="min-w-0 flex-1 truncate">{language.t("dialog.model.chatgptPlan")}</span>
                    <ExternalLink
                      href="https://chatgpt.com/settings/usage"
                      className="flex shrink-0 items-center gap-1 rounded-sm text-v2-text-text-muted no-underline hover:text-v2-text-text-base focus-visible:outline focus-visible:outline-2"
                    >
                      {language.t("dialog.model.chatgptManageUsage")}
                      <Icon name="arrow-up-right" size="small" />
                    </ExternalLink>
                  </div>
                )}
              </div>
            </div>
          </MobilePanelDrawer>
        </Suspense>
      )}
    </>
  )
}
function createModelSelectorController(input: {
  provider: () => string | undefined
  model?: ModelState
  onSelect: () => void
}) {
  const model = input.model ?? useLocal().model
  const allModels = useMemo(
    () =>
      model
        .list()
        .filter((item) =>
          model.visible({
            modelID: item.id,
            providerID: item.provider.id,
          }),
        )
        .filter((item) => (input.provider() ? item.provider.id === input.provider() : true)),
    [],
  )
  return {
    all: () => model.list().filter((item) => (input.provider() ? item.provider.id === input.provider() : true)),
    models: (search: string) => {
      const query = search.trim()
      const filtered = query
        ? allModels.filter((item) => matchesModelSearch(query, [item.name, item.id, item.provider.name]))
        : allModels
      return [...filtered].sort((a, b) => a.name.localeCompare(b.name))
    },
    groups: (models: ModelItem[]) => {
      const byProvider = new Map<string, ModelItem[]>()
      for (const item of models) {
        byProvider.set(item.provider.id, [...(byProvider.get(item.provider.id) ?? []), item])
      }
      return Array.from(byProvider, ([category, items]) => ({
        category,
        items,
      })).sort(sortModelGroups)
    },
    current: () => {
      const value = model.current()
      return value ? modelKey(value) : undefined
    },
    select: (item: ModelItem, variant?: string | null) => {
      model.set(
        {
          modelID: item.id,
          providerID: item.provider.id,
        },
        {
          recent: true,
        },
      )
      if (variant !== undefined) model.variant.set(variant ?? undefined)
      input.onSelect()
    },
    variant: (item: ModelItem) =>
      model.variant.current({
        providerID: item.provider.id,
        modelID: item.id,
      }),
    favorites: () => model.favorite.list().filter((item) => !input.provider() || item.provider.id === input.provider()),
    recent: () =>
      model
        .recent()
        .flatMap((item) => (item && (!input.provider() || item.provider.id === input.provider()) ? [item] : [])),
    toggleFavorite: (item: ModelItem) =>
      model.favorite.toggle({
        providerID: item.provider.id,
        modelID: item.id,
      }),
  }
}
function createProviderLabels(all: () => ModelItem[]) {
  const managed = useMemo(() => consoleModelGroup(all()), [])
  const managedIDs = useMemo(() => new Set(managed?.providers.map((provider) => provider.id)), [managed])
  const canonical = (provider: ModelItem["provider"]) => provider.canonical ?? provider.id.replace(/^console-/, "")
  const direct = useMemo(
    () =>
      new Set(
        all()
          .filter((item) => !managedIDs.has(item.provider.id))
          .map((item) => canonical(item.provider)),
      ),
    [managedIDs],
  )
  return {
    name: (provider: ModelItem["provider"]) => {
      const group = managed
      return group && managedIDs.has(provider.id) ? consoleProviderName(group, provider.name) : provider.name
    },
    // The workspace badge only disambiguates a managed provider that is also connected directly.
    workspace: (provider: ModelItem["provider"]) => {
      const group = managed
      if (!group || !managedIDs.has(provider.id) || !direct.has(canonical(provider))) return
      return group.workspace
    },
  }
}
type ModelGroup = {
  category: string
  items: ModelItem[]
  title?: string
}

// Favorites and recent models lead the list until a search narrows it. As in the TUI, they then leave their provider
// group, so no model is listed twice.
function withSections(input: {
  groups: ModelGroup[]
  favorites: ModelItem[]
  recent: ModelItem[]
  titles: {
    favorite: string
    recent: string
  }
}): ModelGroup[] {
  const favorites = new Set(input.favorites.map(modelKey))
  const recent = input.recent.filter((item) => !favorites.has(modelKey(item)))
  const listed = new Set([...favorites, ...recent.map(modelKey)])
  return [
    ...(input.favorites.length > 0
      ? [
          {
            category: "favorite",
            title: input.titles.favorite,
            items: input.favorites,
          },
        ]
      : []),
    ...(recent.length > 0
      ? [
          {
            category: "recent",
            title: input.titles.recent,
            items: recent,
          },
        ]
      : []),
    ...input.groups.flatMap((group) => {
      const items = group.items.filter((item) => !listed.has(modelKey(item)))
      return items.length > 0
        ? [
            {
              ...group,
              items,
            },
          ]
        : []
    }),
  ]
}
const clamp = (value: number) => Math.max(0, Math.min(1, value))
const round = (value: number) => Math.round(value * 1000) / 1000
type ModelRow = {
  id: string
  item: ModelItem
  group: ModelGroup
}
function createChatgptPlan(current: () => string | undefined) {
  const data = useData()
  const location = useWorkspaceLocation()
  return () => {
    if (!current()?.startsWith("openai:")) return false
    const connection = data.location.integration
      .list(location().ref)
      ?.find((integration) => integration.id === "openai")?.connections[0]
    return connection?.type === "credential" && connection.method === "oauth"
  }
}
function ChatgptPlanFooter() {
  const language = useLanguage()
  return (
    <>
      <div className="h-px bg-v2-border-border-muted" />
      <div className="flex min-h-10 items-center gap-2 px-3 py-2 text-[15px] leading-5 text-v2-text-text-base">
        <ProviderModelIcon
          provider={{
            id: "openai",
            name: "OpenAI",
          }}
          className="shrink-0"
        />
        <span className="min-w-0 flex-1 truncate">{language.t("dialog.model.chatgptPlan")}</span>
        <ExternalLink
          href="https://chatgpt.com/settings/usage"
          className="flex shrink-0 items-center gap-1 rounded-sm text-v2-text-text-muted no-underline hover:text-v2-text-text-base focus-visible:outline focus-visible:outline-2"
        >
          {language.t("dialog.model.chatgptManageUsage")}
          <Icon name="arrow-up-right" size="small" />
        </ExternalLink>
      </div>
    </>
  )
}
export function DialogSelectModel(props: { provider?: string; model?: ModelState }) {
  const dialog = useDialog()
  const language = useLanguage()
  const controller = createModelSelectorController({
    model: props.model,
    provider: () => props.provider,
    onSelect: () => dialog.close(),
  })
  const labels = createProviderLabels(controller.all)
  const chatgptPlan = createChatgptPlan(controller.current)
  const usage = createModelUsage({
    refresh: true,
  })
  const [store, setStore] = createStore({
    search: "",
    navigated: false,
  })
  const [staged, setStaged] = createStore<Record<string, string | null>>({})
  let list: SearchListHandle<ModelRow> | undefined
  const groups = useMemo((): ModelGroup[] => {
    const providers = controller.groups(controller.models(store.search))
    if (store.search.trim()) return providers
    return withSections({
      groups: providers,
      favorites: controller.favorites(),
      recent: controller.recent(),
      titles: {
        favorite: language.t("dialog.model.favorites"),
        recent: language.t("dialog.model.recent"),
      },
    })
  }, [])
  const rows = useMemo(
    () =>
      groups.flatMap((group) =>
        group.items.map(
          (item): ModelRow => ({
            id: modelKey(item),
            item,
            group,
          }),
        ),
      ),
    [groups],
  )
  const variantsOf = (item: ModelItem) => Object.keys(item.variants ?? {})
  const variant = (item: ModelItem) =>
    modelKey(item) in staged ? (staged[modelKey(item)] ?? undefined) : controller.variant(item)
  const choose = (item: ModelItem, value?: string | null) =>
    controller.select(item, value === undefined ? staged[modelKey(item)] : value)
  const setSearch = (value: string) =>
    setStore({
      search: value,
      navigated: false,
    })
  const manage = async () => {
    const { DialogManageModels } = await import("./manage")
    void dialog.show(() => <DialogManageModels />)
  }
  const location = useWorkspaceLocation()
  const connect = async () => {
    const { DialogConnectProvider } = await import("@/providers/connect/dialog")
    // The model chosen after connecting applies to this composer.
    void dialog.show(() => <DialogConnectProvider directory={location().directory} selection={props.model} />)
  }
  let scroller: HTMLDivElement | undefined

  // As on the home page, every header sticks for the whole list, so the next one slides over the stuck one while the
  // stuck label fades out over 16px. The topmost stuck header also fades a gradient in as rows scroll beneath it.
  const fadeHeaders = () => {
    const viewport = scroller?.querySelector<HTMLElement>('[data-slot="search-list-scroll"]')
    if (!viewport) return
    const origin = viewport.getBoundingClientRect().top
    const headers = [...viewport.querySelectorAll<HTMLElement>('[data-slot="search-list-header"]')]

    // Every read before any write, so the scroll lays out once.
    const tops = headers.map((header) => header.getBoundingClientRect().top - origin)
    const stuck = tops.findLastIndex((top) => top < 0.5)
    const labelOf = (header: HTMLElement | undefined) =>
      header?.querySelector<HTMLElement>('[data-slot="model-dialog-header-label"]') ?? undefined
    const labels = headers.map((header, index) => {
      const label = labelOf(header)
      const next = tops[index + 1]
      const nextLabel = labelOf(headers[index + 1])
      if (!label || next === undefined || !nextLabel)
        return {
          label,
          opacity: 1,
        }

      // Fades out as the next label comes up, gone just as it would touch this one.
      return {
        label,
        opacity: clamp((next + nextLabel.offsetTop - label.offsetTop - label.offsetHeight) / 16),
      }
    })
    const header = headers[stuck]
    const row = header?.nextElementSibling
    // How far the rows under the stuck header have scrolled beneath it, from where its first row rests.
    const hidden = header && row ? header.offsetHeight + 4 - (row.getBoundingClientRect().top - origin) : 0
    labels.forEach((item) => item.label?.style.setProperty("opacity", String(round(item.opacity))))
    headers.forEach((item, index) => item.toggleAttribute("data-stuck", index === stuck))
    header?.style.setProperty("--model-dialog-header-fade", String(round(clamp(hidden / 8))))
  }

  // Results that change without a scroll, such as a narrower search, move the headers too.
  useEffect(
    on(rows, () => {
      const frame = requestAnimationFrame(fadeHeaders)
      useEffect(() => {
        return () => cancelAnimationFrame(frame)
      }, [])
    }),
  )

  // The search field keeps focus for the dialog's life: a click anywhere else in the dialog or the rows leaves it there,
  // so the arrow keys always move the highlight instead of scrolling a container. Tab still reaches the search row's
  // buttons, so Add provider and Manage models stay keyboard accessible.
  const field = () => scroller?.querySelector<HTMLInputElement>('[data-slot="text-input-v2-input"]') ?? undefined
  const searchButton = (target: EventTarget | null) =>
    target instanceof Element && !!scroller?.contains(target.closest('[data-slot="text-input-v2-trailing"]'))
  const inDialog = (target: EventTarget | null) =>
    target instanceof Node && !!scroller?.closest('[data-slot="dialog-container"]')?.contains(target)
  createEventListener(
    document,
    "mousedown",
    (event: MouseEvent) => {
      if (inDialog(event.target) && event.target !== field()) event.preventDefault()
    },
    {
      capture: true,
    },
  )
  createEventListener(document, "focusin", (event: FocusEvent) => {
    if (inDialog(event.target) && event.target !== field() && !searchButton(event.target))
      field()?.focus({
        preventScroll: true,
      })
  })
  const onKeyDown = (event: KeyboardEvent, active: ModelRow | undefined) => {
    if (matchKeybind(favoriteKeybind, event)) {
      if (!active) return
      event.preventDefault()
      controller.toggleFavorite(active.item)
      // The model moves between Favorites and its group under the same key, so the highlight follows it.
      list?.setActive(active.id)
      return
    }
    if (event.key === "ArrowDown" || event.key === "ArrowUp" || event.key === "Home" || event.key === "End") {
      setStore("navigated", true)
      return
    }
    if (event.metaKey || event.altKey || event.ctrlKey) return

    // While searching, left and right edit the query until the arrows have moved through the results.
    if ((event.key === "ArrowLeft" || event.key === "ArrowRight") && (!store.search || store.navigated)) {
      const item = active?.item
      if (!item || variantsOf(item).length === 0) return
      event.preventDefault()
      const options = [undefined, ...variantsOf(item)]
      const direction = (event.key === "ArrowRight") !== (language.direction() === "rtl") ? 1 : -1
      const index = options.indexOf(variant(item))
      setStaged(modelKey(item), options[(index + direction + options.length) % options.length] ?? null)
    }
  }
  const Row = (row: { model: ModelRow; attrs: SearchListRow }) => {
    const item = () => row.model.item
    const selected = () => controller.current() === modelKey(item())
    const active = () => row.attrs["data-active"] !== undefined
    return (
      <button
        type="button"
        {...row.attrs}
        data-option-key={row.model.id}
        aria-current={selected() ? "true" : undefined}
      >
        <span data-slot="model-dialog-check">{selected() && <Icon name="check" size="small" />}</span>
        <span data-slot="model-dialog-name">
          <span className="min-w-0 truncate">
            <SearchHighlight text={item().name} />
          </span>
          {/* Favorites and Recent mix providers, so their rows name one, with its workspace when its header has one. */}
          {row.model.group.title && (
            <>
              <span className="min-w-0 shrink-[999] truncate text-v2-text-text-faint">
                {labels.name(item().provider)}
              </span>
              {labels.workspace(item().provider) && (
                <Badge className="shrink-0">{labels.workspace(item().provider)}</Badge>
              )}
            </>
          )}
          {isFreeModel(item()) && <Badge className="shrink-0">{language.t("model.tag.free")}</Badge>}
          {item().latest && <Badge className="shrink-0">{language.t("model.tag.latest")}</Badge>}
        </span>
        {usage(item()) && <ModelUsageTag usage={usage(item())} />}
        {active() && (
          <span data-slot="model-dialog-variant">
            <span className="truncate capitalize">{variant(item()) ?? language.t("common.default")}</span>
          </span>
        )}
      </button>
    )
  }
  return (
    <Dialog className="command-palette command-palette-compact model-dialog" size="normal" fit>
      <div className="sr-only">
        <DialogTitle>{language.t("dialog.model.select.title")}</DialogTitle>
      </div>
      <DialogBody className="command-palette-body" flush>
        <div
          className="contents"
          ref={(element) => {
            scroller = element
            createEventListener(element, "scroll", fadeHeaders, {
              capture: true,
            })
          }}
        >
          <SearchList
            ref={(handle) => (list = handle)}
            query={store.search}
            onQuery={setSearch}
            placeholder={language.t("dialog.model.search.placeholder")}
            trailing={
              <>
                <Tooltip
                  placement="top"
                  gutter={4}
                  value={language.t("command.provider.connect")}
                  ignoreSafeArea={false}
                >
                  <IconButton
                    variant="ghost-muted"
                    icon={<Icon name="plus" size="small" />}
                    aria-label={language.t("command.provider.connect")}
                    onClick={connect}
                  />
                </Tooltip>
                <Tooltip placement="top" gutter={4} value={language.t("dialog.model.manage")} ignoreSafeArea={false}>
                  <IconButton
                    variant="ghost-muted"
                    icon={<Icon name="outline-sliders" size="small" />}
                    aria-label={language.t("dialog.model.manage")}
                    onClick={manage}
                  />
                </Tooltip>
              </>
            }
            items={rows}
            key={(row) => row.id}
            section={(row) => row.group.category}
            header={(row) => (
              <span data-slot="model-dialog-header-label" className="flex min-w-0 items-center gap-1.5">
                {!row.group.title && <ProviderModelIcon provider={row.item.provider} className="shrink-0" />}
                <span className="min-w-0 truncate">{row.group.title ?? labels.name(row.item.provider)}</span>
                {!row.group.title && labels.workspace(row.item.provider) && (
                  <Badge className="shrink-0">{!row.group.title && labels.workspace(row.item.provider)}</Badge>
                )}
              </span>
            )}
            empty={language.t("dialog.model.empty")}
            onSelect={(row) => choose(row.item)}
            onKeyDown={onKeyDown}
          >
            {(row, attrs) => <Row model={row()} attrs={attrs} />}
          </SearchList>
        </div>
        {chatgptPlan() && <ChatgptPlanFooter />}
      </DialogBody>
    </Dialog>
  )
}
