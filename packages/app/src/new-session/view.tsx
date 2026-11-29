/** @jsxImportSource react */
import { createPortal } from "react-dom"
import { clsx } from "clsx"
import { useDialog } from "@aicraft/ui/context/dialog"
import { Tooltip } from "@aicraft/ui/tooltip"
import { Icon } from "@aicraft/ui/icon"
import { Keybind } from "@aicraft/ui/keybind"
import { useCommand } from "@/shell/commands/command"
import { JSX, useMemo } from "react"
import { getFilename } from "@aicraft/util/path"
import { displayName } from "@aicraft/ui/project-avatar"
import { ProjectFolder } from "@aicraft/ui/project-folder"
import { Schema } from "effect"
import { createPresence } from "@/runtime/presence"
import { Composer } from "@/composer/composer"
import { ComposerDropzone } from "@/composer/dropzone"
import type { ComposerModel } from "@/composer/model"
import {
  PromptProjectAddButton,
  type PromptProject,
  type PromptProjectController,
} from "@/new-session/project/selector"
import { NewSessionLocationCard, type NewSessionLocationPicker } from "@/new-session/location/picker"
import * as Popover from "@radix-ui/react-popover"
import { useLanguage } from "@/runtime/i18n/language"
import { useWorkspaceLocation } from "@/workspaces/location"
import { useProviders } from "@/providers/catalog/providers"
import { Persist, persisted } from "@/runtime/persistence/storage"
import { Persistence } from "@/runtime/persistence/schema"
import type { NewSessionWorkspaceController } from "./workspace/controller"
import { NewSessionBranch } from "./workspace/selector"
const providerTipDismissalDuration = 30 * 24 * 60 * 60 * 1000
export const WorkspaceOnboardingSchema = Persistence.struct({
  used: Schema.Boolean,
})
export const ProviderTipSchema = Persistence.struct({
  dismissedAt: Schema.Finite,
})
export function NewSessionView(props: {
  composer: ComposerModel
  project: PromptProjectController
  workspace: NewSessionWorkspaceController
  location: NewSessionLocationPicker
}) {
  const [onboarding, setOnboarding, , onboardingReady] = persisted(
    Persist.global("workspace-onboarding"),
    WorkspaceOnboardingSchema,
    {
      used: false,
    },
  )
  const language = useLanguage()
  const location = (project?: PromptProject) =>
    props.location.open({
      project,
      onWorkspace: (value) => {
        if (value !== "main") setOnboarding("used", true)
      },
    })
  return (
    <div className="@container relative flex flex-col min-h-0 h-full flex-1">
      <div
        data-component="new-session"
        className="relative isolate flex-1 min-h-0 overflow-hidden rounded-[var(--shell-panel-radius,10px)] bg-v2-background-bg-base shadow-[var(--v2-elevation-raised)]"
      >
        <ComposerDropzone
          active={props.composer.state.drag === "active"}
          input={props.composer.model.selection.current()?.capabilities.input}
        />
        {/* The prompt is the anchor of the empty state: it sits on the panel's vertical center, and the welcome
            header stacks above it inside the flexible top row. Centering the whole column instead would push the
            input below the middle by half the height of the wordmark and its subtitle. Both columns share the
            session measure, so the header, the project row and the card keep one axis. */}
        <div className="absolute inset-0 grid grid-rows-[minmax(0,1fr)_auto_minmax(0,1fr)] px-6">
          <div className="mx-auto flex min-h-0 w-full max-w-session flex-col justify-end">
            {/* The welcome header sits centered so the empty state opens like a hero, not a left-aligned form.
                The title runs 26/32 at weight 500: one step larger and lighter than the old 24/600, which read
                as a control label rather than the product's name. */}
            <div data-slot="new-session-welcome" className="mb-3 flex items-center justify-center gap-3">
              <img
                src="/assets/product-mark.png"
                alt=""
                aria-hidden="true"
                width="30"
                height="30"
                className="size-[30px] shrink-0"
              />
              <span className="min-w-0 truncate text-[26px] leading-[32px] font-[500] text-[var(--v2-text-text-base)]">
                {language.t("replica.rail.product")}
              </span>
              <span className="shrink-0 rounded-full bg-[var(--v2-background-bg-layer-02)] px-2 text-[12px] leading-[18px] text-[var(--v2-text-text-muted)] shadow-[inset_0_0_0_0.5px_var(--v2-border-border-base)]">
                {language.t("replica.rail.preview")}
              </span>
            </div>
            <p
              data-slot="new-session-subtitle"
              className="mb-6 text-center text-[14px] leading-[22px] text-[var(--v2-text-text-muted)]"
            >
              {language.t("session.new.welcome.subtitle")}
            </p>
            {/* The project and branch row belongs to the prompt, but it sits in the header column so only the
                card itself decides the centered row. The recent-project shortcuts live in the location dialog
                instead of competing with the input. */}
            <div data-slot="new-session-context" className="mb-2 flex min-w-0 flex-col gap-1">
              {props.project.selected() && (
                <NewSessionLocation
                  project={props.project.selected()}
                  workspace={props.workspace.bar.visible() ? props.workspace.selection.value() : "main"}
                  root={props.workspace[props.project.selected()].root()}
                  branch={<NewSessionBranch workspace={props.workspace} onDone={props.composer.restoreFocus} />}
                  onboarding={onboardingReady() && !onboarding.used && props.workspace.bar.visible()}
                  picker={props.location}
                  onClick={() => location()}
                  onWorktree={
                    props.project.selected().id && props.project.selected().vcs === "git"
                      ? () => location(props.project.selected())
                      : undefined
                  }
                />
              )}
              {props.project.empty() && <PromptProjectAddButton controller={props.project} />}
            </div>
          </div>
          <div className="mx-auto w-full max-w-session">
            <div data-slot="new-session-composer" className="relative z-10 -mx-4">
              <Composer model={props.composer} />
            </div>
          </div>
        </div>
        <NewSessionTips selection={props.composer.model.selection} onDone={props.composer.restoreFocus} />
      </div>
    </div>
  )
}
function NewSessionTips(props: { selection: ComposerModel["model"]["selection"]; onDone: () => void }) {
  const language = useLanguage()
  const dialog = useDialog()
  const sdk = useWorkspaceLocation()
  const providers = useProviders(() => sdk().directory)
  const [providerState, setProviderState, , providerReady] = persisted(
    Persist.global("new-session.provider-tip"),
    ProviderTipSchema,
    {
      dismissedAt: 0,
    },
  )
  const providerVisible = useMemo(
    () =>
      providerReady() &&
      providers.anyConnection() === false &&
      Date.now() - providerState.dismissedAt >= providerTipDismissalDuration,
    [],
  )
  const tip = providerVisible
  const [ref, setRef] = createSignal<HTMLDivElement>()
  const presence = createPresence({
    show: tip,
    element: () => ref ?? null,
  })
  const open = () => {
    if (!tip()) return
    void import("@/providers/connect/dialog").then(({ DialogConnectProvider }) => {
      void dialog.show(() => (
        <DialogConnectProvider directory={sdk().directory} selection={props.selection} onDone={props.onDone} />
      ))
    })
  }
  const dismiss = () => {
    if (!tip()) return
    setProviderState("dismissedAt", Date.now())
  }
  return (
    presence.present() && (
      <div className="pointer-events-none absolute inset-x-0 bottom-4 flex justify-center px-10">
        <div
          ref={setRef}
          data-component="new-session-tip"
          data-visible={tip()}
          className="group/new-session-tip pointer-events-auto relative flex h-6 max-w-full items-center transition-[opacity,transform] duration-[250ms] ease-[cubic-bezier(0.215,0.61,0.355,1)] motion-reduce:transition-none"
          className={clsx({
            "data-[visible=false]:animate-out fade-out slide-out-to-bottom-4": true,
          })}
        >
          <button
            type="button"
            className="flex h-6 min-w-0 items-center rounded-full ps-2 text-[13px] leading-[var(--line-height-compact)] tracking-[-0.04px] text-v2-text-text-faint transition-[background-color,color] duration-150 ease-in-out hover:bg-v2-overlay-simple-overlay-hover hover:text-v2-text-text-muted focus-visible:bg-v2-overlay-simple-overlay-hover focus-visible:text-v2-text-text-muted focus-visible:outline-none"
            onClick={open}
          >
            <span className="truncate">{language.t("home.providerTip")}</span>
            <span className="flex size-6 shrink-0 items-center justify-center" aria-hidden="true">
              <Icon name="chevron-down" size="small" className="-rotate-90" />
            </span>
          </button>
          <Tooltip
            className="hover-reveal absolute left-full top-0 flex h-6 w-7 items-center justify-end delay-0 duration-0 group-hover/new-session-tip:delay-[250ms] group-hover/new-session-tip:duration-150 group-hover/new-session-tip:opacity-100 focus-within:delay-0 focus-within:duration-0 focus-within:opacity-100"
            placement="top"
            openDelay={800}
            value={language.t("common.dismiss")}
          >
            <button
              type="button"
              className="flex size-6 items-center justify-center rounded-full text-v2-icon-icon-muted transition-[background-color,color] duration-150 ease-in-out hover:bg-v2-overlay-simple-overlay-hover hover:text-v2-icon-icon-base focus-visible:bg-v2-overlay-simple-overlay-hover focus-visible:text-v2-icon-icon-base focus-visible:outline-none"
              aria-label={language.t("common.dismiss")}
              onClick={dismiss}
            >
              <Icon name="xmark-small" />
            </button>
          </Tooltip>
        </div>
      </div>
    )
  )
}
const TRIGGER =
  "flex h-[30px] items-center gap-1.5 rounded-full text-start ps-2.5 pe-2 text-[13px] text-v2-text-text-tertiary transition-colors hover:bg-v2-overlay-simple-overlay-hover hover:text-v2-text-text-base focus-visible:bg-v2-overlay-simple-overlay-hover focus-visible:text-v2-text-text-base focus-visible:outline-none"

/** The composer tray: project and worktree pickers, Git context, and the session's directory. */
function NewSessionLocation(props: {
  project: PromptProject
  /** "main", "create", or a worktree directory. */
  workspace: string
  root: string
  branch?: JSX.Element
  onboarding: boolean
  picker: NewSessionLocationPicker
  onClick: () => void
  /** Opens the project's worktree step; without it the project has no worktrees to choose. */
  onWorktree?: () => void
}) {
  const language = useLanguage()
  const command = useCommand()
  command.register("new-session-worktree", () => [
    {
      id: "session.location.select",
      title: language.t("session.location.worktree"),
      category: language.t("command.category.workspace"),
      keybind: "mod+alt+o",
      disabled: !props.onWorktree,
      onSelect: props.onWorktree,
    },
  ])
  const worktree = () => {
    if (props.workspace === "main") return
    if (props.workspace === "create") return language.t("workspace.new")
    return getFilename(props.workspace)
  }

  // The chips toggle their card: the chip that opened it closes it, the other one switches to its own view.
  const toggle = (open: () => void, isOpen: boolean) => (isOpen ? props.picker.setOpen(false) : open())
  let chips: HTMLDivElement | undefined
  return (
    <Popover
      open={props.picker.state.open}
      onOpenChange={(open) => props.picker.setOpen(open)}
      placement="bottom-start"
      gutter={8}
    >
      <Popover.Anchor
        as="div"
        className="relative flex min-h-[30px] min-w-0 items-center gap-3 text-[13px] font-[400] leading-[var(--line-height-compact)] tracking-[-0.04px]"
      >
        <div className="flex min-w-0 max-w-full flex-wrap items-center gap-x-3 gap-y-1">
          <div ref={chips} className="flex min-w-0 max-w-full items-center gap-3">
            {props.onWorktree && (
              <Tooltip
                appearance={props.onboarding ? "large" : undefined}
                placement="top"
                openDelay={800}
                value={
                  <div className="flex flex-col gap-1 text-start">
                    {props.onboarding && (
                      <>
                        <div className="flex items-center gap-1.5 font-[530] text-v2-text-text-base">
                          <Icon name="outline-worktree" size="small" className="shrink-0 text-v2-text-text-accent" />
                          <span>{language.t("workspace.onboarding.title")}</span>
                        </div>
                        <span className="font-[400] text-v2-text-text-muted">
                          {language.t("workspace.onboarding.description")}
                        </span>
                      </>
                    )}
                    <span
                      className="flex items-center justify-between gap-2"
                      className={clsx({
                        "font-[400] text-v2-text-text-muted": props.onboarding,
                      })}
                    >
                      {language.t("session.location.worktree")}
                      {command.keybindParts("session.location.select").length && (
                        <Keybind keys={command.keybindParts("session.location.select")} variant="neutral" />
                      )}
                    </span>
                  </div>
                }
                contentClass={props.onboarding ? "max-w-[280px]" : undefined}
                className="flex min-w-0 shrink-[1000]"
              >
                <button
                  type="button"
                  data-action="prompt-worktree"
                  aria-haspopup="dialog"
                  aria-expanded={props.picker.state.open && !!props[props.onWorktree]}
                  aria-description={language.t("session.location.worktree")}
                  className={`${TRIGGER} min-w-0`}
                  onClick={() => toggle(props.onWorktree, props.picker.state.open && !!props.picker.state.drilled)}
                >
                  <Icon
                    name={props.workspace === "create" ? "plus" : worktree() ? "outline-worktree" : "monitor"}
                    size="small"
                    className="shrink-0 text-v2-icon-icon-muted"
                  />
                  <span className="min-w-0 truncate">
                    {worktree() ?? language.t("session.new.workspace.triggerLocal")}
                  </span>
                  {props.onboarding && (
                    <span
                      data-slot="workspace-onboarding-dot"
                      aria-hidden="true"
                      className="size-1.5 shrink-0 rounded-full bg-v2-text-text-accent"
                    />
                  )}
                </button>
              </Tooltip>
            )}
            <Tooltip
              placement="top"
              openDelay={800}
              value={
                <span className="flex items-center gap-2">
                  {language.t("session.new.project.trigger.tooltip")}
                  {command.keybindParts("project.select").length && (
                    <Keybind keys={command.keybindParts("project.select")} variant="neutral" />
                  )}
                </span>
              }
              className="flex min-w-0"
            >
              <button
                type="button"
                data-action="prompt-project"
                aria-haspopup="dialog"
                aria-expanded={props.picker.state.open && !props.picker.state.drilled}
                aria-description={language.t("session.new.project.trigger.tooltip")}
                className={`${TRIGGER} min-w-0`}
                onClick={() => toggle(props.onClick, props.picker.state.open && !props.picker.state.drilled)}
              >
                <ProjectFolder className="shrink-0" />
                <span className="min-w-0 truncate">{displayName(props.project)}</span>
              </button>
            </Tooltip>
          </div>
          {props.branch}
        </div>
      </Popover.Anchor>
      {createPortal(
        props.picker.state.open && (
          <Popover.Content
            data-component="new-session-card"
            data-slot="new-session-location-card"
            className="z-50 w-[min(320px,calc(100vw-32px))] overflow-hidden rounded-lg bg-v2-background-bg-layer-01 shadow-[var(--v2-elevation-floating)] outline-none"
            onInteractOutside={(event) => {
              // The chips themselves toggle the card; without this the pointerdown would close it before the click.
              if (chips?.contains(event.target as Node)) event.preventDefault()
            }}
            onOpenAutoFocus={(event: Event) => event.preventDefault()}
            onCloseAutoFocus={(event: Event) => event.preventDefault()}
          >
            <NewSessionLocationCard picker={props.picker} drilled={props.picker.state.drilled} />
          </Popover.Content>
        ),
        document.body,
      )}
    </Popover>
  )
}
