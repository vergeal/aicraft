/** @jsxImportSource react */
import { useEffect, useState } from "react"
import { useResource } from "@aicraft/ui/use-resource"
import { Accessor } from "@aicraft/ui/react"
import type { ColorScheme } from "@aicraft/ui/theme/context"
import { useTheme } from "@aicraft/ui/theme/context"
import { monoFontFamily, sansFontFamily, terminalFontFamily, type ReduceMotion, useSettings } from "@/settings/model"
import { usePlatform } from "@/runtime/platform/platform"
import { desktopZoomLevels, type DesktopZoomLevel } from "@/shell/commands/desktop-menu"
import { playSoundById, SOUND_OPTIONS } from "@/shell/notifications/sound"
import { createSoundPreviewController, type ShellOption } from "./behavior"
import { ServerConnection } from "@/runtime/server/registry"
import { useServerCtx } from "@/runtime/server/runtime"
import { useLanguage } from "@/runtime/i18n/language"
import { showToast } from "@/shell/notifications/toast"
export function createServerShellController(server: Accessor<ServerConnection.Any>) {
  const language = useLanguage()
  const serverCtx = useServerCtx(server)

  // Loads again for the controller a server's new credentials start; a server without one keeps the initial value.
  const [resource] = useResource(serverCtx(), async (context) => {
    // The resource skips the request for a server without a context.
    if (!context) return { shells: [] as ShellOption[], shell: undefined as string | undefined };
      const [entries, shells] = await Promise.all([
        context.sdk.api.config.get().catch(() => []),
        context.sdk.api.config.shells().catch(() => []),
      ])
      const boundary = entries.findIndex((entry) => entry.type === "directory")
      const global = boundary === -1 ? entries : entries.slice(0, boundary)
      return {
        shells,
        shell: global
          .flatMap((entry) => (entry.type === "document" && entry.info.shell !== undefined ? [entry.info.shell] : []))
          .at(-1),
      }
  })
  // The value the reader sees: the optimistic shell between a write and the
  // server's echo, or what the last successful load returned.
  const [overridden, setOverridden] = useState<{ shells: ShellOption[]; shell: string | undefined } | undefined>(
    undefined,
  )
  const loaded = resource.latest
  // The resource loads the server's shell list and the configured default together; the optimistic write below
  // replaces the default only, so the list is carried through as it loaded.
  const currentState: { shells: ShellOption[]; shell: string | undefined } = overridden ??
    (loaded ? { shells: [...loaded.shells], shell: loaded.shell } : { shells: [], shell: undefined })
  return {
    shells: () => currentState.shells,
    current: () => currentState.shell ?? "",
    select: (value: string) => {
      const context = serverCtx()
      if (!context || value === (currentState.shell ?? "")) return
      const previous = currentState
      setOverridden({ ...previous, shell: value || undefined })
      void context.sdk.api.experimental.config
        .update({
          shell: value || null,
        })
        .catch((error) => {
          setOverridden(previous)
          showToast({
            variant: "error",
            title: language.t("common.requestFailed"),
            description: error instanceof Error ? error.message : language.t("common.requestFailed"),
          })
        })
    },
  }
}
export function createAppearanceSettingsController() {
  const settings = useSettings()
  const platform = usePlatform()
  const language = useLanguage()
  const theme = useTheme()
  const themes = theme.ids.map((id) => ({
    id,
    name: theme.name(id),
  }))
  useEffect(() => void theme.loadThemes(), [])
  return {
    scheme: {
      current: theme.colorScheme,
      select: (value: ColorScheme) => theme.setColorScheme(value),
    },
    theme: {
      options: themes,
      current: themes.find((option) => option.id === theme.themeId()),
      /** Three colours that stand for a theme in the picker; undefined until its definition has loaded. */
      swatches: (id: string) => {
        const variant = theme.themes[id]?.[theme.mode()] ?? theme.themes[id]?.light
        if (variant?.seeds) return [variant.seeds.neutral, variant.seeds.primary, variant.seeds.interactive]
        if (!variant?.palette) return undefined
        return [
          variant.palette.neutral,
          variant.palette.primary,
          variant.palette.interactive ?? variant.palette.accent ?? variant.palette.primary,
        ]
      },
      // The picker reads `themeId`, so a rejected selection snaps back to the theme still on screen.
      select: async (
        option: {
          id: string
        } | null,
      ) => {
        if (!option) return
        if (await theme.setTheme(option.id)) return
        showToast({
          variant: "error",
          title: language.t("common.requestFailed"),
        })
      },
    },
    zoom: {
      available: () => platform.zoomLevel !== undefined,
      options: [...desktopZoomLevels],
      current: () => platform.zoomLevel?.() ?? 1,
      label: (level: DesktopZoomLevel) =>
        new Intl.NumberFormat(language.intl, {
          style: "percent",
        }).format(level),
      select: (level: DesktopZoomLevel) => void platform.setZoomLevel?.(level),
    },
    reduceMotion: {
      current: settings.appearance.reduceMotion,
      select: (value: ReduceMotion) => settings.appearance.setReduceMotion(value),
    },
    fontSize: {
      current: settings.appearance.fontSize,
      select: (value: number) => settings.appearance.setFontSize(value),
    },
    // One picker per role: the stored family, the stack it resolves to, and its commit.
    fonts: {
      ui: {
        value: settings.appearance.uiFont,
        family: sansFontFamily(settings.appearance.uiFont),
        set: (value: string) => settings.appearance.setUIFont(value),
      },
      code: {
        value: settings.appearance.font,
        family: monoFontFamily(settings.appearance.font),
        set: (value: string) => settings.appearance.setFont(value),
      },
      terminal: {
        value: settings.appearance.terminalFont,
        family: terminalFontFamily(settings.appearance.terminalFont),
        set: (value: string) => settings.appearance.setTerminalFont(value),
      },
    },
  }
}
const noneSound = {
  id: "none",
  label: "sound.option.none",
} as const
export const soundOptions = [noneSound, ...SOUND_OPTIONS]
export type SoundSelectOption = (typeof soundOptions)[number]
export function createSoundSettingsController() {
  const settings = useSettings()
  const preview = createSoundPreviewController(playSoundById)
  const channel = (
    enabled: boolean,
    current: string,
    setEnabled: (value: boolean) => void,
    set: (id: string) => void,
  ) => ({
    current: enabled ? (soundOptions.find((option) => option.id === current) ?? noneSound) : noneSound,
    select: (option: SoundSelectOption | null) => {
      if (!option) return
      if (option.id === "none") {
        setEnabled(false)
        preview.stop()
        return
      }
      setEnabled(true)
      set(option.id)
      preview.play(option.id)
    },
    /** Replays the current sound without touching the stored value. */
    preview: (id: string) => preview.play(id),
  })
  return {
    agent: channel(
      settings.sounds.agentEnabled,
      settings.sounds.agent,
      (value) => settings.sounds.setAgentEnabled(value),
      (id) => settings.sounds.setAgent(id),
    ),
    permissions: channel(
      settings.sounds.permissionsEnabled,
      settings.sounds.permissions,
      (value) => settings.sounds.setPermissionsEnabled(value),
      (id) => settings.sounds.setPermissions(id),
    ),
    questions: channel(
      settings.sounds.questionsEnabled,
      settings.sounds.questions,
      (value) => settings.sounds.setQuestionsEnabled(value),
      (id) => settings.sounds.setQuestions(id),
    ),
    errors: channel(
      settings.sounds.errorsEnabled,
      settings.sounds.errors,
      (value) => settings.sounds.setErrorsEnabled(value),
      (id) => settings.sounds.setErrors(id),
    ),
  }
}
export type ShellSettingsController = ReturnType<typeof createServerShellController>
export type AppearanceSettingsController = ReturnType<typeof createAppearanceSettingsController>
export type SoundSettingsController = ReturnType<typeof createSoundSettingsController>
