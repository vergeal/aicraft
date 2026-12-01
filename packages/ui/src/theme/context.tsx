/** @jsxImportSource react */
// @refresh reload
import { useEffect, useMemo } from "react"
import { useStoreValue } from "../state/use-store"
import { createStore, mutate, snapshot } from "../state/store"
import { useEventListener } from "../react"
import { createSimpleContext } from "../context/helper"
import oc2ThemeJson from "./themes/oc-2.json"
import { resolveThemeVariant, themeToCss } from "./resolve"
import { resolveThemeVariantV2, themeV2ToCss } from "./v2/resolve"
import type { DesktopTheme } from "./types"
export type ColorScheme = "light" | "dark" | "system"
type ThemeState = {
  /** Loaded bundled themes and registered themes, by id. */
  themes: Record<string, DesktopTheme>
  themeId: string
  colorScheme: ColorScheme
  mode: "light" | "dark"
  previewThemeId: string | null
  previewScheme: ColorScheme | null
  /** Registered themes that have not arrived are not coming. */
  settled: boolean
}
const STORAGE_KEYS = {
  THEME_ID: "aicraft-theme-id",
  COLOR_SCHEME: "aicraft-color-scheme",
  THEME_CSS_LIGHT: "aicraft-theme-css-light",
  THEME_CSS_DARK: "aicraft-theme-css-dark",
} as const
const THEME_STYLE_ID = "oc-theme"
let files:
  | Record<
      string,
      () => Promise<{
        default: DesktopTheme
      }>
    >
  | undefined
let ids: string[] | undefined
let known: Set<string> | undefined
function getFiles() {
  if (files) return files
  files = import.meta.glob<{
    default: DesktopTheme
  }>("./themes/*.json")
  return files
}
function themeIDs() {
  if (ids) return ids
  ids = Object.keys(getFiles())
    .map((path) => path.slice("./themes/".length, -".json".length))
    .sort()
  return ids
}
function knownThemes() {
  if (known) return known
  known = new Set(themeIDs())
  return known
}
const names = new Map(
  Object.entries({
    "oc-2": "AI Craft",
    amoled: "AMOLED",
    aura: "Aura",
    ayu: "Ayu",
    carbonfox: "Carbonfox",
    catppuccin: "Catppuccin",
    "catppuccin-frappe": "Catppuccin Frappe",
    "catppuccin-macchiato": "Catppuccin Macchiato",
    cobalt2: "Cobalt2",
    cursor: "Cursor",
    dracula: "Dracula",
    everforest: "Everforest",
    flexoki: "Flexoki",
    github: "GitHub",
    gruvbox: "Gruvbox",
    kanagawa: "Kanagawa",
    "lucent-orng": "Lucent Orng",
    material: "Material",
    matrix: "Matrix",
    mercury: "Mercury",
    monokai: "Monokai",
    nightowl: "Night Owl",
    nord: "Nord",
    "one-dark": "One Dark",
    onedarkpro: "One Dark Pro",
    orng: "Orng",
    "osaka-jade": "Osaka Jade",
    palenight: "Palenight",
    rosepine: "Rose Pine",
    shadesofpurple: "Shades of Purple",
    solarized: "Solarized",
    synthwave84: "Synthwave '84",
    tokyonight: "Tokyonight",
    vercel: "Vercel",
    vesper: "Vesper",
    zenburn: "Zenburn",
  }),
)

// SAFETY: oc-2.json follows desktop-theme.schema.json; JSON modules only widen its colors to `string`, and
// v2/resolve.test.ts resolves the same file as a DesktopTheme.
const oc2Theme = oc2ThemeJson as DesktopTheme

// Storage access throws where localStorage is missing or blocked; every caller treats that as no stored value.
function read(key: string) {
  try {
    return localStorage.getItem(key)
  } catch {
    return null
  }
}
function write(key: string, value: string) {
  try {
    localStorage.setItem(key, value)
  } catch {}
}
function drop(key: string) {
  try {
    localStorage.removeItem(key)
  } catch {}
}
function readScheme(): ColorScheme {
  const value = read(STORAGE_KEYS.COLOR_SCHEME)
  return value === "light" || value === "dark" ? value : "system"
}
function clear() {
  drop(STORAGE_KEYS.THEME_CSS_LIGHT)
  drop(STORAGE_KEYS.THEME_CSS_DARK)
}
function ensureThemeStyleElement(): HTMLStyleElement {
  const existing = document.getElementById(THEME_STYLE_ID)
  if (existing instanceof HTMLStyleElement) return existing
  const element = document.createElement("style")
  element.id = THEME_STYLE_ID
  document.head.appendChild(element)
  return element
}
function getSystemMode(): "light" | "dark" {
  return globalThis.matchMedia?.("(prefers-color-scheme: dark)").matches ? "dark" : "light"
}
function applyThemeCss(theme: DesktopTheme, themeId: string, mode: "light" | "dark") {
  const isDark = mode === "dark"
  const variant = isDark ? theme.dark : theme.light
  const tokens = resolveThemeVariant(variant, isDark)
  const css = themeToCss(tokens)
  const v2 = themeV2ToCss(resolveThemeVariantV2(variant, isDark))
  if (themeId !== "oc-2") {
    write(isDark ? STORAGE_KEYS.THEME_CSS_DARK : STORAGE_KEYS.THEME_CSS_LIGHT, `${css}\n  ${v2}`)
  }
  const fullCss = `:root {
  color-scheme: ${mode};
  --text-mix-blend-mode: ${isDark ? "plus-lighter" : "multiply"};
  ${css}
  ${v2}
}`
  document.getElementById("oc-theme-preload")?.remove()
  ensureThemeStyleElement().textContent = fullCss
  document.documentElement.dataset.theme = themeId
  document.documentElement.dataset.colorScheme = mode
  document.documentElement.style.backgroundColor = isDark ? "#080808" : "#fafafa"

  // Update theme-color meta tag to match light/dark mode
  const meta = document.querySelector('meta[name="theme-color"]')
  if (meta) meta.setAttribute("content", isDark ? "#080808" : "#fafafa")
}
function cacheThemeVariants(theme: DesktopTheme, themeId: string) {
  if (themeId === "oc-2") return
  for (const mode of ["light", "dark"] as const) {
    const isDark = mode === "dark"
    const variant = isDark ? theme.dark : theme.light
    const tokens = resolveThemeVariant(variant, isDark)
    const css = themeToCss(tokens)
    const v2 = themeV2ToCss(resolveThemeVariantV2(variant, isDark))
    write(isDark ? STORAGE_KEYS.THEME_CSS_DARK : STORAGE_KEYS.THEME_CSS_LIGHT, `${css}\n  ${v2}`)
  }
}
/**
 * The theme store lives at module level: the selection outlives the provider
 * that renders it (a preview or a second provider reads the same choice), and a
 * store created in a render body would be a new one on every pass
 * (docs/react-migration/architecture.md rule 8).
 */
const themeStore = createStore<ThemeState>({
  themes: {
    "oc-2": oc2Theme,
  },
  themeId: read(STORAGE_KEYS.THEME_ID) || "oc-2",
  colorScheme: readScheme(),
  mode: "light",
  previewThemeId: null,
  previewScheme: null,
  settled: false,
})
export const { use: useTheme, provider: ThemeProvider } = createSimpleContext({
  name: "Theme",
  init: (props: {
    defaultTheme?: string
    /** The window shows the theme: its colors, or until a registered theme arrives, those cached from the last run. */
    onThemeApplied?: (mode: "light" | "dark", scheme: ColorScheme) => void
  }) => {
    const store = themeStore
    const state = useStoreValue(store)
    // A selected theme that is neither loaded, bundled, nor still coming falls back to the default.
    const active =
      knownThemes().has(state.themeId) || state.themes[state.themeId] || !state.settled ? state.themeId : "oc-2"
    const loads = useMemo(() => new Map<string, Promise<DesktopTheme | undefined>>(), [])
    const load = (id: string) => {
      if (!id) return Promise.resolve(undefined)
      const hit = snapshot(store).themes[id]
      if (hit) return Promise.resolve(hit)
      const pending = loads.get(id)
      if (pending) return pending
      const file = getFiles()[`./themes/${id}.json`]
      if (!file) return Promise.resolve(undefined)
      const task = file()
        .then((mod) => {
          const theme = mod.default
          mutate(store, (draft) => {
            draft.themes[id] = theme
          })
          return theme
        })
        .finally(() => {
          loads.delete(id)
        })
      loads.set(id, task)
      return task
    }
    const applyTheme = (theme: DesktopTheme, themeId: string, mode: "light" | "dark", scheme: ColorScheme) => {
      applyThemeCss(theme, themeId, mode)
      props.onThemeApplied?.(mode, scheme)
    }
    const name = (id: string) => snapshot(store).themes[id]?.name ?? names.get(id) ?? id

    // Bundled and registered themes in one list, alphabetical by name.
    const themeIds = [
      ...themeIDs(),
      ...Object.keys(state.themes).filter((id) => !knownThemes().has(id)),
    ].toSorted((a, b) =>
      name(a).localeCompare(name(b), undefined, {
        sensitivity: "base",
      }),
    )
    const loadThemes = () => Promise.all(themeIDs().map(load)).then(() => snapshot(store).themes)
    const onStorage = (event: StorageEvent) => {
      if (event.key === STORAGE_KEYS.THEME_ID && event.newValue) {
        const next = event.newValue
        mutate(store, (draft) => {
          draft.themeId = next
        })
        if (next === "oc-2") {
          clear()
          return
        }
        void load(next).then((theme) => {
          if (!theme || snapshot(store).themeId !== next) return
          cacheThemeVariants(theme, next)
        })
      }
      if (event.key === STORAGE_KEYS.COLOR_SCHEME && event.newValue) {
        const scheme = readScheme()
        mutate(store, (draft) => {
          draft.colorScheme = scheme
          draft.mode = scheme === "system" ? getSystemMode() : scheme
        })
      }
    }
    useEventListener(window, "storage", onStorage)
    useEffect(() => {
      const mediaQuery = window.matchMedia("(prefers-color-scheme: dark)")
      const onMedia = () => {
        if (snapshot(store).colorScheme !== "system") return
        mutate(store, (draft) => {
          draft.mode = getSystemMode()
        })
      }
      mediaQuery.addEventListener("change", onMedia)
      const savedTheme = read(STORAGE_KEYS.THEME_ID) || props.defaultTheme || "oc-2"
      const savedScheme = readScheme()
      mutate(store, (draft) => {
        if (savedTheme !== draft.themeId) draft.themeId = savedTheme
        if (savedScheme !== draft.colorScheme) draft.colorScheme = savedScheme
        draft.mode = savedScheme === "system" ? getSystemMode() : savedScheme
      })
      void load(savedTheme).then((theme) => {
        if (!theme || snapshot(store).themeId !== savedTheme) return
        cacheThemeVariants(theme, savedTheme)
      })
      return () => mediaQuery.removeEventListener("change", onMedia)
      // Runs once: it reconciles the stored values the initial state was read from, then listens for system changes.
    }, [])
    useEffect(() => {
      const theme = snapshot(store).themes[active]
      if (theme) {
        // The selected theme is gone, so the next start paints the default theme instead of its cached colors. The
        // choice stays stored and returns with the theme.
        if (active !== snapshot(store).themeId) clear()
        applyTheme(theme, active, snapshot(store).mode, snapshot(store).colorScheme)
        return
      }

      // A bundled theme is loading: keep what is on screen until it arrives.
      if (knownThemes().has(active)) return
      // A registered theme may still arrive: the colors cached from the last run stay on screen meanwhile.
      props.onThemeApplied?.(snapshot(store).mode, snapshot(store).colorScheme)
      // `mode` is a dependency too: a light/dark switch repaints the same theme with its other variant.
    }, [active, state.mode])

    /** Resolves false and keeps the previous theme when the selection cannot be applied. */
    const setTheme = async (id: string) => {
      const previous = snapshot(store).themeId
      if (!id) {
        console.warn(`Theme "${id}" not found`)
        return false
      }
      if (id !== "oc-2" && !knownThemes().has(id) && !snapshot(store).themes[id]) {
        console.warn(`Theme "${id}" not found`)
        return false
      }
      mutate(store, (draft) => {
        draft.themeId = id
      })
      if (id === "oc-2") {
        write(STORAGE_KEYS.THEME_ID, id)
        clear()
        return true
      }
      const theme = await load(id)

      // A newer selection owns the slot by now, so this result no longer decides what shows.
      if (snapshot(store).themeId !== id) return true

      // The theme never loaded: go back to the one on screen instead of leaving a name that did not apply.
      if (!theme) {
        mutate(store, (draft) => {
          draft.themeId = previous
        })
        return false
      }
      cacheThemeVariants(theme, id)
      write(STORAGE_KEYS.THEME_ID, id)
      return true
    }
    const setColorScheme = (scheme: ColorScheme) => {
      mutate(store, (draft) => {
        draft.colorScheme = scheme
        draft.mode = scheme === "system" ? getSystemMode() : scheme
      })
      write(STORAGE_KEYS.COLOR_SCHEME, scheme)
    }
    return {
      /** Getter, not a value: a caller reads it after the selection settles, outside the render that changed it. */
      themeId: () => active,
      colorScheme: () => state.colorScheme,
      mode: () => state.mode,
      ids: themeIds,
      name,
      loadThemes,
      themes: state.themes,
      setTheme,
      setColorScheme,
      /** Lists a theme beside the bundled ones until the returned function withdraws it. */
      registerTheme: (theme: DesktopTheme) => {
        mutate(store, (draft) => {
          draft.themes[theme.id] = theme
        })
        return () => {
          // A theme registered again under the same id replaces this one; leave it.
          if (snapshot(store).themes[theme.id] !== theme) return
          mutate(store, (draft) => {
            delete draft.themes[theme.id]
          })
        }
      },
      /**
       * Every theme source has registered what it will: a selected theme that is still missing is not coming, so the
       * window shows the default theme and keeps the choice for when it returns.
       */
      settle: () =>
        mutate(store, (draft) => {
          draft.settled = true
        }),
      previewTheme: (id: string) => {
        if (!id) return
        if (id !== "oc-2" && !knownThemes().has(id) && !snapshot(store).themes[id]) return
        mutate(store, (draft) => {
          draft.previewThemeId = id
        })
        void load(id).then((theme) => {
          if (!theme || snapshot(store).previewThemeId !== id) return
          const scheme = snapshot(store).previewScheme
          const mode = scheme ? (scheme === "system" ? getSystemMode() : scheme) : snapshot(store).mode
          applyTheme(theme, id, mode, scheme ?? snapshot(store).colorScheme)
        })
      },
      previewColorScheme: (scheme: ColorScheme) => {
        mutate(store, (draft) => {
          draft.previewScheme = scheme
        })
        const mode = scheme === "system" ? getSystemMode() : scheme
        const id = snapshot(store).previewThemeId ?? active
        void load(id).then((theme) => {
          if (!theme) return
          if ((snapshot(store).previewThemeId ?? active) !== id) return
          if (snapshot(store).previewScheme !== scheme) return
          applyTheme(theme, id, mode, scheme)
        })
      },
      commitPreview: () => {
        const previewed = snapshot(store).previewThemeId
        const scheme = snapshot(store).previewScheme
        // The theme is already on screen from the preview; this only settles the selection.
        if (previewed) void setTheme(previewed)
        if (scheme) setColorScheme(scheme)
        mutate(store, (draft) => {
          draft.previewThemeId = null
          draft.previewScheme = null
        })
      },
      cancelPreview: () => {
        mutate(store, (draft) => {
          draft.previewThemeId = null
          draft.previewScheme = null
        })
        const id = active
        void load(id).then((theme) => {
          if (!theme || active !== id) return
          applyTheme(theme, id, snapshot(store).mode, snapshot(store).colorScheme)
        })
      },
    }
  },
})
