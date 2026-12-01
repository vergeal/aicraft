/** @jsxImportSource react */
import type { PluginInfo } from "@aicraft/client"
import type { SkillInfo } from "@aicraft/client/promise"
import { Catalog } from "@aicraft/schema/catalog"
import { Button } from "@aicraft/ui/button"
import { useDialog } from "@aicraft/ui/context/dialog"
import { Icon } from "@aicraft/ui/icon"
import { Loader } from "@aicraft/ui/loader"
import { useEffect, useState } from "react"
import { useNavigate, useParams } from "react-router"
import { useExploreInstalled } from "@/explore/installed"
import { pluginLabel } from "@/providers/catalog/plugin"
import { useLanguage } from "@/runtime/i18n/language"
import { useServerSDK } from "@/runtime/server/client"
import { ServerProvider, useData } from "@/runtime/server/current"
import { useServers } from "@/runtime/server/registry"
import { showToast } from "@/shell/notifications/toast"
import { ModuleHeader, ModulePage } from "@/shell/module-page"
import { loadCatalog, loadLocalCatalog, type CatalogPlugin, type CatalogSkill, type CatalogSource } from "./catalog"
import { ExploreMarket, type MarketEntry, type MarketSection, type MarketSource } from "./market"
import { PluginInstallDialog } from "./plugin-install-dialog"
import { CatalogPluginDetail, categoryLabels, InstalledPluginDetail, UninstallPluginDialog } from "./plugins"
import {
  CatalogSkillDetail,
  InstallSkillDialog,
  InstalledSkillDetail,
  isBuiltinSkill,
  SkillReferenceButton,
} from "./skills"
import "./explore.css"
import "@/settings/settings.css"

/** Plugins and skills live here instead of Settings, so both are one click from the rail. */
export function ExploreScreen() {
  const servers = useServers()

  // Explore manages the first configured server, the one Home opens with.
  const connection = servers.list[0]

  return connection ? (
    <ServerProvider conn={connection}>
      <ExplorePage />
    </ServerProvider>
  ) : (
    <div className="min-h-0 flex-1" aria-busy="true" />
  )
}

type ExploreItem =
  | {
      kind: "plugin"
      plugin: PluginInfo
    }
  | {
      kind: "skill"
      skill: SkillInfo
    }
  | {
      kind: "catalog-plugin"
      entry: CatalogPlugin
    }
  | {
      kind: "catalog-skill"
      entry: CatalogSkill
    }

/** The two shelves of the catalog; the page's top tabs switch between them. */
export const EXPLORE_SECTIONS = ["plugins", "skills"] as const

export type ExploreSection = (typeof EXPLORE_SECTIONS)[number]

/** A stable colour bucket per entry, so a tile keeps its identity across renders and restarts. */
const toneOf = (id: string) => [...id].reduce((hash, char) => (hash * 31 + (char.codePointAt(0) ?? 0)) % 997, 0) % 8

/** Where an entry comes from: an installed entry keeps its plugin source, a catalog entry is what can be installed. */
const sourceKindOf = (item: ExploreItem): MarketSource["kind"] => {
  switch (item.kind) {
    case "plugin":
      return item.plugin.source.type
    case "skill":
      return isBuiltinSkill(item.skill) ? "builtin" : "local"
    case "catalog-plugin":
    case "catalog-skill":
      return "available"
  }
}

const SOURCE_LABELS = {
  builtin: "explore.plugins.source.builtin",
  package: "explore.plugins.source.package",
  local: "explore.plugins.source.local",
  sdk: "explore.plugins.source.sdk",
  project: "explore.plugins.source.local",
  available: "explore.market.source.available",
} as const

const isPluginItem = (item: ExploreItem) => item.kind === "plugin" || item.kind === "catalog-plugin"

/** The id a detail URL carries. An installed plugin without an id is named by its label, as the list does. */
const itemID = (item: ExploreItem) => {
  switch (item.kind) {
    case "plugin":
      return item.plugin.id ?? pluginLabel(item.plugin)
    case "skill":
      return item.skill.id
    case "catalog-plugin":
      return item.entry.id
    case "catalog-skill":
      return item.entry.id
  }
}

const sectionOf = (item: ExploreItem): ExploreSection => (isPluginItem(item) ? "plugins" : "skills")

const itemText = (item: ExploreItem) => {
  switch (item.kind) {
    case "plugin":
      return `${pluginLabel(item.plugin)}\n${item.plugin.display?.description ?? ""}\n${item.plugin.id ?? ""}`
    case "skill":
      return `${item.skill.name}\n${item.skill.description}\n${item.skill.id}`
    case "catalog-plugin":
      return `${item.entry.name}\n${item.entry.description}\n${item.entry.package}\n${item.entry.author}`
    case "catalog-skill":
      return `${item.entry.title}\n${item.entry.description}\n${item.entry.id}`
  }
}

/** The skill shelves, in reading order: what this project has, then what can be installed. */
const SKILL_SHELVES = [
  {
    key: "installed",
    title: "explore.skills.group.installed",
  },
  {
    key: "available",
    title: "explore.skills.group.available",
  },
] as const

/** Built-in skills ship with the app; they end their category section and carry a badge instead of a shelf of their own. */
const isBuiltinItem = (item: ExploreItem) => item.kind === "skill" && isBuiltinSkill(item.skill)

const skillShelfOf = (item: ExploreItem) => {
  if (item.kind === "catalog-skill") return "available"

  if (item.kind === "skill") return "installed"

  return undefined
}

/**
 * The explore workspace. The top tabs split plugins from skills, each shelf is one card pack per category, and every
 * row opens its own page at `/explore/<section>/<id>`.
 */
function ExplorePage() {
  const language = useLanguage()
  const server = useServerSDK()
  const data = useData()
  const dialog = useDialog()
  const installed = useExploreInstalled()

  const params = useParams<{
    section?: string
    id?: string
  }>()

  const navigate = useNavigate()
  const [query, setQuery] = useState("")
  const [syncing, setSyncing] = useState(true)
  const [syncError, setSyncError] = useState("")

  // The catalog is fetched once per mount and re-fetched on demand; `refreshing` is the handle the
  // refresh action and the install dialog pull.
  // Each shelf loads from its own endpoint, and a failure on one must not empty the other.
  const [pluginCatalog, setPluginCatalog] = useState<CatalogSource["plugins"]>([])
  const [skillCatalog, setSkillCatalog] = useState<CatalogSource["skills"]>([])
  const [catalogLoading, setCatalogLoading] = useState(true)
  const [refreshing, setRefreshing] = useState(0)

  const loadCatalogEntries = async () => {
    setCatalogLoading(true)
    const [plugins, skills] = await Promise.allSettled([loadLocalCatalog(server), loadCatalog(server)])
    setPluginCatalog(plugins.status === "fulfilled" ? plugins.value.plugins : [])
    setSkillCatalog(skills.status === "fulfilled" ? skills.value.skills : [])
    setCatalogLoading(false)
  }

  useEffect(() => {
    void loadCatalogEntries()
  }, [refreshing])
  const refetchCatalog = () => setRefreshing((count) => count + 1)
  const pluginCatalogEntries = pluginCatalog
  const skillCatalogEntries = skillCatalog

  // A catalog entry the server already loads must not offer a second install.
  const installedIDs = new Set(installed.plugins.flatMap((plugin) => (plugin.id ? [plugin.id] : [])))

  // A plugin lists the skills it contributes on its own card, so the installed list only holds the user's skills.
  const contributed = installedIDs
  const ownSkills = installed.skills.filter((skill) => !skill.plugin || !contributed.has(skill.plugin))
  // Before the server reports its skills, every entry would look uninstalled, so wait instead of flashing the list.
  const knownSkills = new Set(installed.skills.map((skill) => skill.id))

  const discoverableSkills = installed.skillsLoaded
    ? skillCatalogEntries.filter((entry) => !knownSkills.has(entry.id))
    : []

  const syncSkills = async (target: string) => {
    setSyncing(true)
    setSyncError("")

    try {
      await data.location.skill.sync({
        directory: target,
      })
    } catch (error) {
      setSyncError(error instanceof Error ? error.message : String(error))
    } finally {
      setSyncing(false)
    }
  }

  // One read follows the location and a reconnect; it does not loop on the state it writes.
  const connectionStatus = server.connection.status()
  useEffect(() => {
    const target = installed.directory

    // A page with no project has nothing to read, and leaving `syncing` set would keep the refresh button disabled so
    // the page could never recover once a project appears.
    if (!target) {
      setSyncing(false)

      return
    }

    if (connectionStatus !== "connected") {
      setSyncing(false)

      return
    }

    void syncSkills(target)
  }, [installed.directory, connectionStatus])
  const section = (): ExploreSection => (params.section === "skills" ? "skills" : "plugins")
  const detailID = () => params.id
  const needle = query.trim().toLocaleLowerCase()

  const matches = (item: ExploreItem) =>
    sectionOf(item) === section() && (!needle || itemText(item).toLocaleLowerCase().includes(needle))

  // The page keeps its search field; the platform shortcut focuses it instead of opening a separate overlay.
  let searchField: HTMLInputElement | undefined

  const focusSearch = () => {
    searchField?.focus()
    searchField?.select()
  }

  useEffect(() => {
    const listener = (event: KeyboardEvent) => {
      if (!(event.metaKey || event.ctrlKey) || event.key.toLowerCase() !== "f") return
      event.preventDefault()
      focusSearch()
    }

    document.addEventListener("keydown", listener)

    return () => document.removeEventListener("keydown", listener)
  }, [])

  const installedItems: ExploreItem[] = [
    ...installed.plugins.map((plugin) => ({
      kind: "plugin" as const,
      plugin,
    })),
    ...ownSkills.map((skill) => ({
      kind: "skill" as const,
      skill,
    })),
  ]

  const availableItems: ExploreItem[] = [
    ...pluginCatalogEntries
      .filter((entry) => !installedIDs.has(entry.id))
      .map((entry) => ({
        kind: "catalog-plugin" as const,
        entry,
      })),
    ...discoverableSkills.map((entry) => ({
      kind: "catalog-skill" as const,
      entry,
    })),
  ]

  const installedMatches = installedItems.filter(matches)
  const availableMatches = availableItems.filter(matches)
  const results = [...installedMatches, ...availableMatches]
  const openSection = (next: ExploreSection) => navigate(`/explore/${next}`)
  const openItem = (item: ExploreItem) => navigate(`/explore/${sectionOf(item)}/${encodeURIComponent(itemID(item))}`)

  const uninstallPlugin = (plugin: PluginInfo) =>
    void dialog.show(() => (
      <UninstallPluginDialog plugin={plugin} onUninstalled={() => installed.refetchPlugins()} />
    ))

  const installCatalogPlugin = (entry: CatalogPlugin) =>
    void dialog.show(() => (
      <PluginInstallDialog
        package={entry.package}
        name={entry.name}
        integrated={entry.integrated}
        bundle={entry.bundle}
        id={entry.id}
        entry={entry}
        versions={entry.versions}
        onInstalled={() => installed.refetchPlugins()}
      />
    ))

  const reloadPlugin = async (plugin: PluginInfo) => {
    if (!plugin.id) return
    await server.api.experimental.plugin.reload({
      id: plugin.id,
    })
    installed.refetchPlugins()
  }

  const retryRuntime = async (plugin: PluginInfo) => {
    if (!plugin.id) return
    await server.api.experimental.plugin.runtime.retry({
      id: plugin.id,
    })
    installed.refetchPlugins()
  }

  const refresh = () => {
    void refetchCatalog()
    installed.refetchPlugins()
    void syncSkills(installed.directory)
  }

  const installPlugin = () =>
    void dialog.show(() => <PluginInstallDialog onInstalled={() => installed.refetchPlugins()} />)

  const installCatalogSkill = (entry: CatalogSkill) =>
    void dialog.show(() => (
      <InstallSkillDialog
        directory={installed.directory}
        initial={{
          id: entry.id,
          name: entry.title,
          description: entry.description,
          instructions: entry.instructions,
        }}
        onInstalled={() => {
          void syncSkills(installed.directory)
          showToast({
            variant: "success",
            title: language.t("explore.skills.install.success"),
          })
        }}
      />
    ))

  /** One row of the market: its identity, its origin, one line about it, and the one action the row offers. */
  const marketEntry = (item: ExploreItem): MarketEntry => {
    const id = itemID(item)
    const source = sourceKindOf(item)
    const sourceLabel = language.t(SOURCE_LABELS[source])

    const base = {
      key: `${item.kind}:${id}`,
      tone: toneOf(id),
      source: {
        kind: source,
        label: sourceLabel,
      },
    }

    switch (item.kind) {
      case "plugin": {
        const name = pluginLabel(item.plugin)
        const failed = item.plugin.state.status === "failed"

        return {
          ...base,
          name,
          description: failed
            ? language.t("explore.plugins.state.failedHint")
            : (item.plugin.display?.description ?? ""),
          icon: item.plugin.display?.icon,
          glyph: "plugin",
          failed,
          label: language.t("explore.market.row.installed", {
            name,
            source: sourceLabel,
          }),
          open: () => openItem(item),
        }
      }

      case "skill": {
        const name = item.skill.name
        const description = item.skill.description ?? ""

        return {
          ...base,
          // A skill without its own mark gets a generated colour, so one skill keeps one tile across restarts.
          tone: toneOf(`${name}\n${description}`),
          name,
          description,
          icon: item.skill.icon,
          glyph: "skill",
          badge: isBuiltinSkill(item.skill) ? language.t("explore.market.badge.builtin") : undefined,
          failed: false,
          label: language.t("explore.market.row.installed", {
            name,
            source: sourceLabel,
          }),
          open: () => openItem(item),
        }
      }

      case "catalog-plugin": {
        const name = item.entry.name

        return {
          ...base,
          name,
          description: item.entry.description,
          icon: item.entry.icon,
          glyph: "plugin",
          failed: false,
          label: language.t("explore.market.row.available", {
            name,
            source: sourceLabel,
          }),
          open: () => openItem(item),
          install: () => installCatalogPlugin(item.entry),
          installLabel: language.t("explore.market.install", {
            name,
          }),
        }
      }

      case "catalog-skill": {
        const name = item.entry.title

        return {
          ...base,
          tone: toneOf(`${name}\n${item.entry.description}`),
          name,
          description: item.entry.description,
          icon: item.entry.icon,
          glyph: "skill",
          failed: false,
          label: language.t("explore.market.row.available", {
            name,
            source: sourceLabel,
          }),
          open: () => openItem(item),
          install: () => installCatalogSkill(item.entry),
          installLabel: language.t("explore.market.install", {
            name,
          }),
        }
      }
    }
  }

  /** The category a plugin with this id declares, used when a plugin-contributed skill does not carry its own. */
  const pluginCategory = (id: string) => installed.plugins.find((plugin) => plugin.id === id)?.display?.category

  const categoryOfItem = (item: ExploreItem): Catalog.Category | undefined => {
    switch (item.kind) {
      case "plugin":
        return item.plugin.display?.category
      case "catalog-plugin":
        return item.entry.category
      case "skill":
        return item.skill.category ?? (item.skill.plugin ? pluginCategory(item.skill.plugin) : undefined)
      case "catalog-skill":
        return item.entry.category
    }
  }

  /**
   * One section per client category, in the order the product defines them, then the entries whose author declared
   * none. An empty category is not painted, so a shelf shows only the headings it has content for.
   */
  const sectionsOf = (items: readonly ExploreItem[]): MarketSection[] =>
    [...Catalog.Categories, undefined].flatMap((category): MarketSection[] => {
      const group = items.filter((item) => categoryOfItem(item) === category)

      if (group.length === 0) return []

      return [
        {
          key: category ?? "other",
          title: language.t(category ? categoryLabels[category] : "explore.market.category.other"),
          entries: group.map(marketEntry),
        },
      ]
    })

  // A shelf is one installed state; each shelf is split into the client's categories in reading order.
  const groups = (() => {
    const items = results

    if (section() === "plugins") {
      const shelves = [
        {
          key: "installed",
          title: "explore.plugins.group.installed",
          items: items.filter((item) => item.kind === "plugin"),
        },
        {
          key: "available",
          title: "explore.plugins.group.available",
          items: items.filter((item) => item.kind === "catalog-plugin"),
        },
      ] as const

      return shelves.flatMap((shelf) => {
        const sections = sectionsOf(shelf.items)

        if (sections.length === 0) return []

        return [
          {
            key: `plugin:${shelf.key}`,
            title: language.t(shelf.title),
            entries: [],
            sections,
          },
        ]
      })
    }

    return SKILL_SHELVES.flatMap((shelf) => {
      const group = items.filter((item) => skillShelfOf(item) === shelf.key)

      if (group.length === 0) return []

      // The app's own skills trail their category section, so the project's work reads first inside the shelf.
      const ordered =
        shelf.key === "installed"
          ? [...group.filter((item) => !isBuiltinItem(item)), ...group.filter(isBuiltinItem)]
          : group

      return [
        {
          key: `skill:${shelf.key}`,
          title: language.t(shelf.title),
          entries: [],
          sections: sectionsOf(ordered),
        },
      ]
    })
  })()

  // A read that never ran leaves `syncing` false, so a page without a project shows its empty state instead of a
  // skeleton that can never resolve.
  const loading = syncing && !installed.skillsLoaded && installed.plugins.length === 0

  // The detail URL names one entry; an installed one wins over a catalog entry that shares its id.
  const detail: ExploreItem | undefined = (() => {
    const target = detailID()

    if (!target) return undefined

    if (section() === "plugins") {
      const plugin = installed.plugins.find((plugin) => (plugin.id ?? pluginLabel(plugin)) === target)

      if (plugin)
        return {
          kind: "plugin",
          plugin,
        }
      const entry = pluginCatalogEntries.find((entry) => entry.id === target)

      return entry
        ? {
            kind: "catalog-plugin",
            entry,
          }
        : undefined
    }

    const skill = installed.skills.find((skill) => skill.id === target)

    if (skill)
      return {
        kind: "skill",
        skill,
      }
    const entry = skillCatalogEntries.find((entry) => entry.id === target)

    return entry
      ? {
          kind: "catalog-skill",
          entry,
        }
      : undefined
  })()

  // A row's page is only missing after the catalog that could provide it has finished loading.
  const detailLoading = catalogLoading

  // A detail page replaces the market, tabs included, so it carries its own way back to the shelf.
  const backTo = (target: ExploreSection) => (
    <Button
      size="small"
      variant="ghost-muted"
      icon="outline-arrow-left"
      onClick={() => navigate(`/explore/${target}`)}
    >
      {language.t(target === "plugins" ? "explore.plugins.back" : "explore.skills.back")}
    </Button>
  )

  const detailPage = () => {
    const item = detail

    if (!item) {
      return (
        <ModulePage label={language.t("explore.title")}>
          <ModuleHeader title={language.t("explore.title")} />
          {detailLoading ? (
            <div className="flex justify-center py-16" aria-busy="true">
              <Loader />
            </div>
          ) : (
            <p className="module-search-empty">{language.t("explore.detail.missing")}</p>
          )}
        </ModulePage>
      )
    }

    switch (item.kind) {
      case "plugin":
        return (
          <ModulePage label={pluginLabel(item.plugin)}>
            <ModuleHeader
              title={pluginLabel(item.plugin)}
              description={item.plugin.display?.description}
              actions={backTo("plugins")}
            />
            <InstalledPluginDetail
              plugin={item.plugin}
              skills={installed.skills}
              onUninstall={() => uninstallPlugin(item.plugin)}
              onRetry={() => reloadPlugin(item.plugin)}
              onRuntimeRetry={() => retryRuntime(item.plugin)}
            />
          </ModulePage>
        )
      case "catalog-plugin":
        return (
          <ModulePage label={item.entry.name}>
            <ModuleHeader
              title={item.entry.name}
              description={item.entry.description}
              actions={backTo("plugins")}
            />
            <CatalogPluginDetail entry={item.entry} onInstall={() => installCatalogPlugin(item.entry)} />
          </ModulePage>
        )
      case "skill":
        return (
          <ModulePage label={item.skill.name}>
            <ModuleHeader
              title={item.skill.name}
              description={item.skill.description}
              actions={
                <>
                  {backTo("skills")}
                  <SkillReferenceButton skill={item.skill} />
                </>
              }
            />
            <InstalledSkillDetail skill={item.skill} />
          </ModulePage>
        )
      case "catalog-skill":
        return (
          <ModulePage label={item.entry.title}>
            <ModuleHeader
              title={item.entry.title}
              description={item.entry.description}
              actions={backTo("skills")}
            />
            <CatalogSkillDetail entry={item.entry} />
          </ModulePage>
        )
    }
  }

  const listPage = () => (
    <ModulePage label={language.t("explore.title")} wide>
      <ExploreMarket
        sectionKey={section()}
        tabsLabel={language.t("explore.market.tabs.label")}
        tabs={EXPLORE_SECTIONS.map((shelf) => ({
          id: shelf,
          label: language.t(shelf === "plugins" ? "explore.nav.plugins" : "explore.nav.skills"),
          selected: section() === shelf,
          onSelect: () => openSection(shelf),
        }))}
        title={language.t(section() === "plugins" ? "explore.plugins.title" : "explore.skills.title")}
        description={language.t(section() === "plugins" ? "explore.plugins.description" : "explore.skills.description")}
        query={query}
        searchPlaceholder={language.t(
          section() === "plugins" ? "explore.plugins.search.placeholder" : "explore.skills.search.placeholder",
        )}
        searchLabel={language.t("explore.search.placeholder")}
        onQuery={setQuery}
        setField={(element) => (searchField = element)}
        refreshLabel={language.t("explore.plugins.refresh")}
        refreshing={syncing}
        onRefresh={refresh}
        addLabel={language.t("explore.plugins.add")}
        onAdd={section() === "plugins" ? installPlugin : undefined}
        loading={loading}
        groups={groups}
        emptyTitle={language.t(
          query.trim()
            ? section() === "plugins"
              ? "explore.market.empty.plugins"
              : "explore.market.empty.skills"
            : section() === "plugins"
              ? "explore.plugins.empty.title"
              : "explore.skills.empty.title",
        )}
        emptyHint={language.t(
          query.trim()
            ? "explore.market.empty.hint"
            : section() === "plugins"
              ? "explore.plugins.empty.description"
              : "explore.skills.empty.description",
        )}
        alert={
          syncError ? (
            <div className="explore-error" role="alert">
              <Icon name="outline-hexagonal-warning" size="small" className="shrink-0" />
              <span className="min-w-0 flex-1 break-words">{syncError}</span>
              <Button size="small" variant="ghost-muted" onClick={() => void syncSkills(installed.directory)}>
                {language.t("explore.plugins.error.retry")}
              </Button>
            </div>
          ) : undefined
        }
      />
    </ModulePage>
  )

  return detailID() ? detailPage() : listPage()
}
