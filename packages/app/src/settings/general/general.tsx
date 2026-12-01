/** @jsxImportSource react */
import { useEffect, useState } from "react"
import { useResource } from "@aicraft/ui/use-resource"
import { Component } from "@aicraft/ui/react"
import { useMediaQuery } from "@/settings/media-query"
import { Select } from "@aicraft/ui/select"
import { Switch } from "@aicraft/ui/switch"
import { useLanguage } from "@/runtime/i18n/language"
import { usePlatform } from "@/runtime/platform/platform"
import { PluginSettingsSections } from "@/runtime/plugin/settings-page-view"
import {
  type CollapseTiming,
  type FollowUpBehavior,
  type TimelineWidth,
  type TranscriptViewMode,
  type WorkspaceDefaultDestination,
  useSettings,
} from "@/settings/model"
import { formatKeybind } from "@/shell/commands/command"
import { SettingsList } from "@/settings/list"
import { SettingsRow } from "@/settings/row"
import { createShellOptions } from "./behavior"
import type { ShellSettingsController } from "./controllers"
import { SettingsPageHeader } from "@/settings/page-header"
import "@/settings/settings.css"

const AutoApprovePermissionsSetting: Component = () => {
  const language = useLanguage()
  const settings = useSettings()

  return (
    <SettingsRow
      title={language.t("command.permissions.autoaccept.enable")}
      description={language.t("settings.permissions.autoAccept.default.description")}
    >
      <div data-action="settings-auto-accept-permissions">
        <Switch
          aria-label={language.t("command.permissions.autoaccept.enable")}
          checked={settings.permissions.autoApproveDefault}
          onChange={(checked) => settings.permissions.setAutoApproveDefault(checked)}
        />
      </div>
    </SettingsRow>
  )
}

const WorkspaceDestinationSetting: Component = () => {
  const language = useLanguage()
  const settings = useSettings()

  const options: {
      value: WorkspaceDefaultDestination
      label: string
    }[] = [
      {
        value: "local",
        label: language.t("settings.workspaces.default.local"),
      },
      {
        value: "new",
        label: language.t("settings.workspaces.default.new"),
      },
    ]

  return (
    <SettingsRow
      title={language.t("settings.workspaces.default.title")}
      description={language.t("settings.workspaces.default.description")}
    >
      <Select
        data-action="settings-workspace-destination"
        options={options}
        current={options.find((option) => option.value === settings.workspaces.defaultDestination)}
        value={(option) => option.value}
        label={(option) => option.label}
        placement="bottom-end"
        gutter={6}
        onSelect={(option) => option && settings.workspaces.setDefaultDestination(option.value)}
      />
    </SettingsRow>
  )
}

export const ShellSetting: Component<{
  controller: ShellSettingsController
  /** Search reveals the row with the default action; the Servers page names the other servers' rows apart. */
  action?: string
}> = (props) => {
  const language = useLanguage()

  // Read during render: the shell list arrives from the platform after mount, so a memo kept the first, empty one.
  const options = createShellOptions({
    shells: props.controller.shells(),
    current: props.controller.current(),
  })

  return (
    <SettingsRow
      title={language.t("settings.general.row.shell.title")}
      description={language.t("settings.general.row.shell.description")}
    >
      <Select
        data-action={props.action ?? "settings-shell"}
        options={options}
        current={options.find((option) => option.value === props.controller.current()) ?? options[0]}
        placement="bottom-end"
        gutter={6}
        value={(option) => option.id}
        label={(option) => {
          if (option.id === "auto") return language.t("settings.general.row.shell.autoDefault")

          if (!option.terminalOnly) return option.name

          return `${option.name} (${language.t("settings.general.row.shell.terminalOnly")})`
        }}
        onSelect={(option) => option && props.controller.select(option.value)}
      />
    </SettingsRow>
  )
}

const FollowUpBehaviorSetting: Component = () => {
  const language = useLanguage()
  const settings = useSettings()

  const options: {
      value: FollowUpBehavior
      label: string
    }[] = [
      {
        value: "queue",
        label: language.t("settings.general.row.followUpBehavior.queue"),
      },
      {
        value: "steer",
        label: language.t("settings.general.row.followUpBehavior.steer"),
      },
    ]

  return (
    <SettingsRow
      title={language.t("settings.general.row.followUpBehavior.title")}
      description={language.t("settings.general.row.followUpBehavior.description", {
        keybind: formatKeybind("mod+enter", language.t),
      })}
    >
      <Select
        data-action="settings-follow-up-behavior"
        options={options}
        current={options.find((option) => option.value === settings.general.followUpBehavior)}
        value={(option) => option.value}
        label={(option) => option.label}
        placement="bottom-end"
        gutter={6}
        onSelect={(option) => option && settings.general.setFollowUpBehavior(option.value)}
      />
    </SettingsRow>
  )
}

const TranscriptViewSetting: Component = () => {
  const language = useLanguage()
  const settings = useSettings()

  const options: {
      value: TranscriptViewMode
      label: string
    }[] = [
      {
        value: "compact",
        label: language.t("settings.general.row.transcriptView.compact"),
      },
      {
        value: "standard",
        label: language.t("settings.general.row.transcriptView.standard"),
      },
      {
        value: "detailed",
        label: language.t("settings.general.row.transcriptView.detailed"),
      },
      {
        value: "verbose",
        label: language.t("settings.general.row.transcriptView.verbose"),
      },
    ]

  return (
    <SettingsRow
      title={language.t("settings.general.row.transcriptView.title")}
      description={language.t("settings.general.row.transcriptView.description")}
    >
      <Select
        data-action="settings-transcript-view"
        options={options}
        current={options.find((option) => option.value === settings.general.transcriptView)}
        value={(option) => option.value}
        label={(option) => option.label}
        placement="bottom-end"
        gutter={6}
        onSelect={(option) => option && settings.general.setTranscriptView(option.value)}
      />
    </SettingsRow>
  )
}

const TimelineWidthSetting: Component = () => {
  const language = useLanguage()
  const settings = useSettings()

  const options: {
      value: TimelineWidth
      label: string
    }[] = [
      {
        value: "focused",
        label: language.t("settings.timeline.row.width.focused"),
      },
      {
        value: "comfortable",
        label: language.t("settings.timeline.row.width.comfortable"),
      },
      {
        value: "wide",
        label: language.t("settings.timeline.row.width.wide"),
      },
    ]

  return (
    <SettingsRow
      title={language.t("settings.timeline.row.width.title")}
      description={language.t("settings.timeline.row.width.description")}
    >
      <Select
        data-action="settings-timeline-width"
        options={options}
        current={options.find((option) => option.value === settings.general.timelineWidth)}
        value={(option) => option.value}
        label={(option) => option.label}
        placement="bottom-end"
        gutter={6}
        onSelect={(option) => option && settings.general.setTimelineWidth(option.value)}
      />
    </SettingsRow>
  )
}

const CollapseTimingSetting: Component = () => {
  const language = useLanguage()
  const settings = useSettings()

  const options: {
      value: CollapseTiming
      label: string
    }[] = [
      {
        value: "completion",
        label: language.t("settings.general.row.collapseTiming.completion"),
      },
      {
        value: "next-input",
        label: language.t("settings.general.row.collapseTiming.nextInput"),
      },
    ]

  return (
    <SettingsRow
      title={language.t("settings.general.row.collapseTiming.title")}
      description={language.t("settings.general.row.collapseTiming.description")}
    >
      <Select
        data-action="settings-collapse-timing"
        options={options}
        current={options.find((option) => option.value === settings.general.collapseTiming)}
        value={(option) => option.value}
        label={(option) => option.label}
        placement="bottom-end"
        gutter={6}
        onSelect={(option) => option && settings.general.setCollapseTiming(option.value)}
      />
    </SettingsRow>
  )
}

const LanguageSetting = () => {
  const language = useLanguage()

  // Read during render: a dictionary that finishes loading must reach the labels, and a memo froze the English fallback.
  const options = language.locales.map((locale) => ({
    value: locale,
    label: language.label(locale),
  }))

  return (
    <SettingsRow
      title={language.t("settings.general.row.language.title")}
      description={language.t("settings.general.row.language.description")}
    >
      <Select
        data-action="settings-language"
        options={options}
        placement="bottom-end"
        gutter={6}
        current={options.find((option) => option.value === language.locale)}
        value={(option) => option.value}
        label={(option) => option.label}
        onSelect={(option) => option && language.setLocale(option.value)}
      />
    </SettingsRow>
  )
}

export const SettingsGeneral: Component = () => {
  const language = useLanguage()
  const platform = usePlatform()
  const settings = useSettings()
  const mobile = useMediaQuery("(max-width: 767px)")
  const desktop = platform.platform === "desktop"
  // The platform owns these two toggles. Each starts from its reading and keeps
  // the value the reader just chose, so a failed write can be rolled back.
  const [pinchZoom, setPinchZoom] = useState(false)

  const [readPinchZoom] = useResource(desktop && "getPinchZoomEnabled" in platform ? true : undefined, () =>
    Promise.resolve(platform.getPinchZoomEnabled?.() ?? false).catch(() => false),
  )

  useEffect(() => {
    if (readPinchZoom.latest === undefined) return
    setPinchZoom(readPinchZoom.latest)
  }, [readPinchZoom.latest])

  const onPinchZoomChange = (checked: boolean) => {
    setPinchZoom(checked)
    const update = platform.setPinchZoomEnabled?.(checked)

    if (!update) return
    void update.catch(() => setPinchZoom(!checked))
  }

  const [spellcheck, setSpellcheck] = useState(true)

  const [readSpellcheck] = useResource(
    desktop && "getSpellcheckEnabled" in platform ? true : undefined,
    () => platform.getSpellcheckEnabled?.().catch(() => true) ?? Promise.resolve(true),
  )

  useEffect(() => {
    if (readSpellcheck.latest === undefined) return
    setSpellcheck(readSpellcheck.latest)
  }, [readSpellcheck.latest])

  const onSpellcheckChange = (checked: boolean) => {
    setSpellcheck(checked)
    void platform.setSpellcheckEnabled?.(checked).catch(() => setSpellcheck(!checked))
  }

  return (
    <>
      <SettingsPageHeader
        title={language.t("settings.nav.general")}
        description={language.t("settings.preferences.description")}
      />
      <div className="settings-tab-body">
        <GeneralSection />
        <BehaviorSection language={language} settings={settings} />

        {desktop && (
          <DesktopSection
            language={language}
            pinchZoom={pinchZoom}
            onPinchZoomChange={onPinchZoomChange}
            spellcheck={spellcheck}
            onSpellcheckChange={onSpellcheckChange}
          />
        )}

        {mobile && (
          <div className="settings-section">
            <SettingsList>
              <SettingsRow
                title={language.t("settings.general.row.mobileTitlebarBottom.title")}
                description={language.t("settings.general.row.mobileTitlebarBottom.description")}
              >
                <div data-action="settings-mobile-titlebar-bottom">
                  <Switch
                    aria-label={language.t("settings.general.row.mobileTitlebarBottom.title")}
                    checked={settings.general.mobileTitlebarPosition === "bottom"}
                    onChange={(checked) => settings.general.setMobileTitlebarPosition(checked ? "bottom" : "top")}
                  />
                </div>
              </SettingsRow>
            </SettingsList>
          </div>
        )}

        <PluginSettingsSections page="general" />
      </div>
    </>
  )
}

function GeneralSection() {
  return (
    <div className="settings-section">
      <SettingsList>
        <LanguageSetting />
        <WorkspaceDestinationSetting />
        <PluginSettingsSections page="general" section="general" />
      </SettingsList>
    </div>
  )
}

function BehaviorSection(props: {
  language: ReturnType<typeof useLanguage>
  settings: ReturnType<typeof useSettings>
}) {
  return (
    <div className="settings-section">
      <h3 className="settings-section-title">{props.language.t("settings.general.group.behavior")}</h3>
      <SettingsList>
        <AutoApprovePermissionsSetting />

        <SettingsRow
          title={props.language.t("settings.general.row.showCustomAgents.title")}
          description={props.language.t("settings.general.row.showCustomAgents.description")}
        >
          <div data-action="settings-show-custom-agents">
            <Switch
              aria-label={props.language.t("settings.general.row.showCustomAgents.title")}
              checked={props.settings.general.showCustomAgents}
              onChange={(checked) => props.settings.general.setShowCustomAgents(checked)}
            />
          </div>
        </SettingsRow>

        <FollowUpBehaviorSetting />
        <TranscriptViewSetting />
        <TimelineWidthSetting />
        <CollapseTimingSetting />
      </SettingsList>
    </div>
  )
}

function DesktopSection(props: {
  language: ReturnType<typeof useLanguage>
  pinchZoom: boolean
  onPinchZoomChange: (checked: boolean) => void
  spellcheck: boolean
  onSpellcheckChange: (checked: boolean) => void
}) {
  return (
    <div className="settings-section">
      <h3 className="settings-section-title">{props.language.t("settings.general.group.desktop")}</h3>
      <SettingsList>
        <SettingsRow
          title={props.language.t("settings.general.row.pinchZoom.title")}
          description={props.language.t("settings.general.row.pinchZoom.description")}
        >
          <div data-action="settings-pinch-zoom">
            <Switch
              aria-label={props.language.t("settings.general.row.pinchZoom.title")}
              checked={props.pinchZoom}
              onChange={props.onPinchZoomChange}
            />
          </div>
        </SettingsRow>
        <SettingsRow
          title={props.language.t("settings.general.row.spellcheck.title")}
          description={props.language.t("settings.general.row.spellcheck.description")}
        >
          <div data-action="settings-spellcheck">
            <Switch
              aria-label={props.language.t("settings.general.row.spellcheck.title")}
              checked={props.spellcheck}
              onChange={props.onSpellcheckChange}
            />
          </div>
        </SettingsRow>
      </SettingsList>
    </div>
  )
}
