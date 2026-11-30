/** @jsxImportSource react */
import { ImagePreview } from "@aicraft/ui/image-preview"
import { useDialog } from "@aicraft/ui/context/dialog"
import type { ReferenceInfo } from "@aicraft/client/promise"
import type { Links, MountedSession } from "@aicraft/aix/gui"
import { createElement, useEffect, useMemo, useState } from "react"
import { Predicate } from "effect"
import type { ComposerSuggestion } from "./types"
import { createComposerEditor, createComposerEditorState, type ComposerEditorModel } from "./editor/interaction"
import { selectionFromLines, type SelectedLineRange, useFile } from "@/workspaces/files/model"
import { useComments } from "@/composer/comments"
import { useCommand } from "@/shell/commands/command"
import { useLanguage } from "@/runtime/i18n/language"
import { usePluginHost } from "@/runtime/plugin/host"
import { usePluginAttachment } from "@/runtime/plugin/host-apis"
import { usePlatform } from "@/runtime/platform/platform"
import { useWorkspaceLocation } from "@/workspaces/location"
import { useData, useServer } from "@/runtime/server/current"
import { useServerSDK } from "@/runtime/server/client"
import { readLocalImage } from "@/runtime/server/image"
import { showToast } from "@/shell/notifications/toast"
import { formatServerError } from "@/runtime/server/errors"
import { Skill } from "@aicraft/schema/skill"
import { Session } from "@aicraft/schema/session"
import { abort } from "@aicraft/util/abort"
import { parseSessionMention } from "@aicraft/util/session-mention"
import { createKnownServerSessions, createServerSessionEntries } from "@/shell/commands/palette"
import { rankSessionTitle } from "./session-match"
import { useTabs } from "@/shell/tabs/tabs"
import type { ComposerAdapter, ComposerControls, ComposerQueue } from "./adapter"
import { isAttachment } from "./prompt-parts"
import { isCommentItem } from "./state"
import type { PromptHistoryComment } from "./history/entry"
import { createComposerHistory } from "./history/store"
import { useComposerSubmit } from "./submit"
import { composerSubmitView } from "./machine"
import { useAttachmentDestination } from "./attachments/destination"
import { parseClientSlashCommand } from "./client-slash-command"
export type ComposerModel = ComposerEditorModel & {
  readonly model: ComposerControls["model"]
}
const sendFailedTitle = {
  shell: "prompt.toast.shellSendFailed.title",
  command: "prompt.toast.commandSendFailed.title",
  prompt: "prompt.toast.promptSendFailed.title",
} as const
const agentIcon = (name: string) => {
  if (name === "build") return "outline-console"
  if (name === "plan") return "outline-text"
  return undefined
}
export function createComposerModel(
  adapter: ComposerAdapter,
  options?: {
    queue?: ComposerQueue
    sessionID?: string
  },
): ComposerModel {
  const sdk = useWorkspaceLocation()
  const data = useData()
  const server = useServer()
  const available = () =>
    server.conn.type !== "plugin" || !server.conn.managed || server.ctx.sdk.connection.status() === "connected"
  const files = useFile()
  const links = usePluginHost().links
  const plugins = usePluginAttachment()
  const comments = useComments()
  const dialog = useDialog()
  const command = useCommand()
  const language = useLanguage()
  const platform = usePlatform()
  const serverSDK = useServerSDK()
  const tabs = useTabs()
  const prompt = adapter.state
  // Editor actions write the captured store directly, rather than going through the context methods.
  // Quote sources follow the context items they belong to.
  const contextKeys = prompt.context
    .items()
    .map((item) => item.key)
    .join("\u0000")
  useEffect(() => {
    prompt.quoteSource.retain(contextKeys ? contextKeys.split("\u0000") : [])
  }, [contextKeys, prompt.quoteSource])
  let editor: HTMLDivElement | undefined
  // A path attachment's image is read through the server, which can see both local and uploaded paths.
  const pathImages = new Map<string, Promise<string | undefined>>()
  const pathImageReads = new AbortController()
  useEffect(() => {
    return () => {
      abort(pathImageReads)
      pathImages.forEach((url) => void url.then((value) => value && URL.revokeObjectURL(value)))
    }
  }, [])
  const [interaction, setInteraction] = useState(() => createComposerEditorState(prompt.mode.current()))
  const ready = adapter.ready()
  const promptMode = prompt.mode.current()
  useEffect(() => {
    if (!ready) return
    // Project external draft changes without another mode write clearing restored retry metadata.
    setInteraction({
      ...interaction,
      mode: promptMode,
      ...(promptMode === "shell" ? { popover: { type: "closed" as const } } : {}),
    })
  }, [ready, promptMode])
  const mode = interaction.mode
  const history = createComposerHistory({
    directory: sdk().directory,
    sessionID: options?.sessionID,
  })
  const recent = useMemo(() => {
    const all = plugins.files.opened
    const active = plugins.files.active()
    return active ? [active, ...all.filter((path: string) => path !== active)] : all
  }, [plugins.files.opened])
  const attachments = useMemo(() => prompt.current().filter(isAttachment), [])

  // The debug replay flag lives on the Session's metadata, so the control reads the same durable state the
  // runner does and a reload keeps it (see `SessionMetadata.REPLAY_REASONING_KEY`).
  const replayReasoning = useMemo(() => {
    if (adapter.kind !== "active-session") return false
    return Session.replayReasoning(data.session.get(adapter.session().id)?.metadata)
  }, [])
  const commentCount = useMemo(() => {
    if (mode === "shell") return 0
    return prompt.context.items().filter(isCommentItem).length
  }, [])
  const blank = useMemo(() => {
    const text = prompt
      .current()
      .map((part) => ("content" in part ? part.content : ""))
      .join("")
    return text.trim().length === 0 && attachments.length === 0 && commentCount === 0
  }, [attachments, commentCount])
  const stopping = useMemo(() => adapter.working() && blank, [blank])
  const placeholder = () => {
    if (mode === "shell")
      return language.t("prompt.placeholder.shell", {
        example: "git status",
      })
    if (adapter.working() || (options?.queue?.count() ?? 0) > 0)
      return language.t("ui.promptInput.placeholder.followUp", {
        slash: "/",
        at: "@",
      })
    return language.t("ui.promptInput.placeholder.normal", {
      slash: "/",
      at: "@",
    })
  }
  const historyComments = () => {
    const byID = new Map(comments.all().map((item) => [`${item.file}\n${item.id}`, item] as const))
    return prompt.context.items().flatMap((item) => {
      const comment = item.comment?.trim()
      if (!comment || item.type !== "file") return []
      const selection = item.commentID ? byID.get(`${item.path}\n${item.commentID}`)?.selection : undefined
      const nextSelection =
        selection ??
        (item.selection
          ? ({
              start: item.selection.startLine,
              end: item.selection.endLine,
            } satisfies SelectedLineRange)
          : undefined)
      if (!nextSelection) return []
      return [
        {
          id: item.commentID ?? item.key,
          path: item.path,
          selection: {
            ...nextSelection,
          },
          comment,
          time: item.commentID ? (byID.get(`${item.path}\n${item.commentID}`)?.time ?? Date.now()) : Date.now(),
          origin: item.commentOrigin,
          preview: item.preview,
        } satisfies PromptHistoryComment,
      ]
    })
  }
  const restoreHistoryComments = (items: PromptHistoryComment[]) => {
    comments.replace(
      items.map((item) => ({
        id: item.id,
        file: item.path,
        selection: {
          ...item.selection,
        },
        comment: item.comment,
        time: item.time,
      })),
    )
    // History records file comments only; notes and quotes stay with the draft while it is browsed.
    prompt.context.replaceComments([
      ...prompt.context.items().filter((item) => item.type !== "file"),
      ...items.map((item) => ({
        type: "file" as const,
        path: item.path,
        selection: selectionFromLines(item.selection),
        comment: item.comment,
        commentID: item.id,
        commentOrigin: item.origin,
        preview: item.preview,
      })),
    ])
  }
  const referenceDescription = (reference: ReferenceInfo) =>
    reference.source.type === "git" ? reference.source.repository : reference.source.path
  const references = useMemo(
    () =>
      (
        data.location.reference.list({
          directory: sdk().directory,
        }) ?? []
      )
        .filter((reference) => !reference.hidden)
        .map((reference) => ({
          id: `reference:${reference.name}`,
          kind: "reference" as const,
          label: `@${reference.name}`,
          path: reference.path,
          description: reference.description ?? referenceDescription(reference),
          mention: {
            type: "file" as const,
            path: reference.path,
            content: `@${reference.name}`,
            start: 0,
            end: 0,
            mime: "application/x-directory",
            filename: reference.name,
          },
        })),
    [],
  )
  const skills = useMemo(
    () =>
      data.location.skill.list({
        directory: sdk().directory,
      }) ?? [],
    [],
  )
  let sessionSearch: string | undefined
  const [sessionSearched, setSessionSearched] = useState<string | undefined>(undefined)
  const sessions = createServerSessionEntries({
    server: server.key,
    known: createKnownServerSessions(() => server.ctx),
    // The entry loader still reads its projects as an accessor.
    projects: () => server.ctx.projects.list,
    load: async (search, signal) => {
      const page = await serverSDK.api.session.list(
        {
          subagent: false,
          search,
          archived: false,
          limit: 50,
        },
        {
          signal,
        },
      )
      page.data.forEach(data.session.remember)
      return page
    },
    get: async (sessionID, signal) => {
      const session = await serverSDK.api.session.get(
        {
          sessionID,
        },
        {
          signal,
        },
      )
      data.session.remember(session)
      return session
    },
    untitled: () => language.t("command.session.new"),
    category: () => language.t("command.category.session"),
    recentCategory: () => language.t("palette.group.recentSessions"),
    recentLimit: Number.POSITIVE_INFINITY,
  })
  const context = useMemo(
    () => [
      ...references,
      ...skills.map((skill) => ({
        id: `skill:${skill.id}`,
        kind: "skill" as const,
        label: `@${skill.id}`,
        description: skill.description,
        mention: {
          type: "skill" as const,
          id: Skill.ID.make(skill.id),
          name: Skill.Name.make(skill.name),
          content: `@${skill.id}`,
          start: 0,
          end: 0,
        },
      })),
      ...adapter
        .controls()
        .agents.available.filter((agent) => !agent.hidden && agent.mode !== "primary")
        .map((agent) => ({
          id: `agent:${agent.name}`,
          kind: "agent" as const,
          label: `@${agent.name}`,
          mention: {
            type: "agent" as const,
            name: agent.name,
            content: `@${agent.name}`,
            start: 0,
            end: 0,
          },
        })),
      ...recent.map((path) => ({
        id: `file:${path}`,
        kind: "file" as const,
        label: path,
        path,
        recent: true,
        mention: {
          type: "file" as const,
          path,
          content: `@${path}`,
          start: 0,
          end: 0,
        },
      })),
    ],
    [references, skills, recent],
  )
  const slashCommands = useMemo(
    () => [
      ...(
        data.location.command.list({
          directory: sdk().directory,
        }) ?? []
      ).map((item) => ({
        id: `custom.${item.name}`,
        trigger: item.name,
        title: item.name,
        description: item.description,
        type: "custom" as const,
      })),
      ...command.options
        .filter((item) => !item.disabled && !item.id.startsWith("suggested.") && item.slash)
        .map((item) => ({
          id: item.id,
          trigger: item.slash!,
          title: item.title,
          description: item.description,
          arguments: item.slashArguments,
          type: "builtin" as const,
        })),
    ],
    [],
  )
  const commands = useMemo(
    () => [
      ...slashCommands.map((item) => ({
        id: item.id,
        kind: "command" as const,
        label: `/${item.trigger}`,
        trigger: item.trigger,
        title: item.title,
        description: item.description,
        keybind: command.keybindParts(item.id),
      })),
    ],
    [slashCommands],
  )
  const variants = useMemo(() => ["default", ...adapter.controls().model.selection.variant.list()], [])
  const submission = useComposerSubmit({
    adapter,
    mode: () => mode,
    commands: () =>
      data.location.command.list({
        directory: sdk().directory,
      }),
    editor: () => editor,
    queueScroll: () =>
      requestAnimationFrame(() =>
        editor?.scrollIntoView({
          block: "nearest",
        }),
      ),
    addToHistory: (value, mode) => controller.addHistory(value, mode),
    removeFromHistory: (value, mode, comments) => history.remove(value, mode, mode === "shell" ? [] : comments),
    resetHistory: () => controller.resetHistory(),
    setMode: (next) =>
      controller.dispatch({
        type: next === "shell" ? "mode.shell" : "mode.normal",
      }),
    closePopover: () =>
      controller.dispatch({
        type: "popover.close",
      }),
    delivery: (alternate) => {
      const queue = options?.queue
      if (!queue) return "steer"
      return (alternate ? queue.alternate() : queue.delivery()) ?? "steer"
    },
    notify: {
      missingSelection: () =>
        showToast({
          title: language.t("prompt.toast.modelAgentRequired.title"),
          description: language.t("prompt.toast.modelAgentRequired.description"),
        }),
      unqueueable: () =>
        showToast({
          title: language.t("prompt.toast.unqueueable.title"),
        }),
      failed: (kind, error) =>
        showToast({
          title: language.t(sendFailedTitle[kind]),
          description:
            kind === "command"
              ? formatServerError(error, language.t, language.t("common.requestFailed"))
              : composerErrorMessage(language, error),
        }),
    },
    comments: {
      capture: historyComments,
      clear: comments.clear,
      restore: restoreHistoryComments,
    },
    clientCommand: (text) => {
      const selected = parseClientSlashCommand(slashCommands, text)
      if (!selected) return

      // A command declines only keys, so a slash command's `false` means nothing more.
      return async () => {
        await command.trigger(selected.id, "slash", selected.input)
      }
    },
  })
  const submitView = useMemo(() => composerSubmitView(submission.state), [submission.state])
  const controller = createComposerEditor({
    store: prompt.store,
    state: [interaction, setInteraction],
    history: {
      entries: (mode) =>
        history.entries(mode).map((entry) => ({
          prompt: entry.prompt,
          metadata: entry.comments,
        })),
      add: (value, mode) => history.add(value, mode, mode === "shell" ? [] : historyComments()),
      capture: historyComments,
      // SAFETY: `entries` stores each entry's comments as its metadata, and the editor restores only metadata it read there.
      restore: (metadata) => restoreHistoryComments(metadata as PromptHistoryComment[]),
    },
    commands: () => commands,
    context: () => context,
    searchSessions: (query) => {
      if (interaction.popover.type !== "context") {
        // Closing aborts the search, so reopening on the same query must fetch again.
        sessionSearch = undefined
        return []
      }

      // The server narrows by the first word; the title match then needs the whole query.
      const search = firstWord(query)
      if (search !== sessionSearch) {
        sessionSearch = search
        void sessions.search(search).then(
          () => sessionSearch === search && setSessionSearched(search),
          () => sessionSearch === search && setSessionSearched(search),
        )
      }
      const project = sdk().current?.project.id
      const open = new Set(
        tabs.store.flatMap((tab) => (tab.type === "session" && tab.server === server.key ? [tab.sessionId] : [])),
      )
      return sessions
        .items("")
        .flatMap((entry) => {
          if (adapter.kind === "active-session" && entry.sessionID === adapter.session().id) return []
          const mention = entry.sessionID && parseSessionMention(entry.sessionID)
          if (!mention) return []
          const local = !project || entry.project?.id === project || entry.directory === sdk().directory

          // A bare `@` offers this project's recent sessions; other projects appear once a title is typed.
          if (!query && !local) return []
          const rank = query ? rankSessionTitle(entry.title, query) : 0
          if (rank === undefined) return []
          const suggestion: ComposerSuggestion = {
            id: `session:${mention.id}`,
            kind: "session",
            label: entry.title,
            description: entry.description,
            mention: {
              type: "session",
              id: Session.ID.make(mention.id),
              content: `@${entry.title}`,
              start: 0,
              end: 0,
            },
          }
          return [
            {
              suggestion,
              local,
              rank,
              open: open.has(mention.id),
              updated: entry.updated ?? 0,
            },
          ]
        })
        .toSorted(
          (a, b) =>
            Number(b.local) - Number(a.local) ||
            a.rank - b.rank ||
            Number(b.open) - Number(a.open) ||
            b.updated - a.updated,
        )
        .slice(0, 5)
        .map((item) => item.suggestion)
    },
    sessionsPending: (query) => sessionSearched !== firstWord(query),
    searchContextFiles: async (query, signal) =>
      (
        await files.searchFilesAndDirectories(query, {
          signal,
        })
      ).map((path) => ({
        id: `file:${path}`,
        kind: "file",
        label: path,
        path,
        mention: {
          type: "file",
          path,
          content: `@${path}`,
          start: 0,
          end: 0,
        },
      })),
    onQuoteComment: (item, comment) =>
      prompt.context.updateComment(item.commentID, {
        comment,
      }),
    quoteComment: prompt.quoteComment,
    onContextRemove(item) {
      if (item.type === "file" && item.commentID) comments.remove(item.path, item.commentID)
    },
    openAttachment(attachment, origin) {
      void controller.previewAttachment(attachment).then((src) => {
        if (src)
          dialog.show(() => createElement(ImagePreview, { src, alt: attachment.filename, origin }))
      })
    },
    readImage(path) {
      const existing = pathImages.get(path)
      if (existing) return existing
      const url = readLocalImage(serverSDK.api, sdk().directory, path, pathImageReads.signal)
        .then((blob) => blob && URL.createObjectURL(blob))
        .catch(() => undefined)
      pathImages.set(path, url)
      // A failed read retries the next time the attachment shows.
      void url.then((value) => value || pathImages.delete(path))
      return url
    },
    openContext(key) {
      const item = controller.contextItem(key)
      if (item?.type === "note") {
        // The plugin that attached the note reveals its subject.
        const href = item.live?.href ?? item.href
        if (href)
          links.open({
            href,
            origin: item.origin,
            session: plugins.current,
          })
        return
      }
      if (item?.type === "file") openComment(item, links, plugins.current, files, comments)
    },
    onEditor(element) {
      // SAFETY: the editor's only `setEditor` call passes its editable root, a `<div>` (`editor/editor.tsx`).
      editor = element as HTMLDivElement
      if (adapter.kind === "active-session") adapter.setEditor(editor)
    },
    onSuggestionSelect(item) {
      if (item.kind !== "command") return
      const selected = slashCommands.find((entry) => entry.id === item.id)
      if (!selected || selected.type === "custom") return
      if (selected.arguments) return
      return () => command.trigger(selected.id, "slash")
    },
    attachments: {
      picker: platform.openAttachmentPickerDialog,
      directory: () => sdk().directory,
      destination: useAttachmentDestination(adapter.controls),
      isDialogActive: () => !!dialog.active,
      duplicate: () =>
        showToast({
          title: language.t("prompt.toast.attachmentDuplicate.title"),
        }),
      onError: (error) =>
        showToast({
          variant: "error",
          title: language.t("common.requestFailed"),
          description: error instanceof Error ? error.message : String(error),
        }),
      readClipboardImage: platform.readClipboardImage,
      getPathForFile: platform.getPathForFile,
      onDragCancel: platform.onDragCancel,
      store: platform.draftStore?.putBlob,
    },
    view: {
      placeholder,
      get agent() {
        const agents = adapter.controls().agents
        return agents.visible && agents.options.length > 0
          ? {
              options: () =>
                adapter.controls().agents.options.map((name) => ({
                  id: name,
                  label: name,
                  icon: agentIcon(name),
                })),
              current: () => adapter.controls().agents.current,
              onSelect: (value: string) => adapter.controls().agents.select(value),
              keybind: () => command.keybindParts("agent.cycle"),
            }
          : undefined
      },
      variant: {
        options: () => {
          const preview = adapter.controls().model.preview
          return (preview ? ["default", ...preview.variants] : variants).map((value) => ({
            id: value,
            label: value,
          }))
        },
        current: () =>
          adapter.controls().model.preview?.variant ??
          adapter.controls().model.selection.variant.current() ??
          "default",
        onSelect: (value) => {
          if (adapter.controls().model.loading) return
          adapter.controls().model.selection.variant.set(value === "default" ? undefined : value)
        },
        keybind: () => command.keybindParts("model.variant.cycle"),
      },
      // Debug only: a durable Session carries the flag in its metadata, so it survives a reload and stays with
      // this Session alone. The draft of a new Session has no session row yet, so it offers no control.
      reasoningReplay:
        adapter.kind === "active-session"
          ? {
              on: () => replayReasoning,
              toggle: () => {
                void adapter
                  .session()
                  .api.update({
                    sessionID: adapter.session().id,
                    metadata: {
                      ...(data.session.get(adapter.session().id)?.metadata ?? {}),
                      [Session.REPLAY_REASONING_KEY]: !replayReasoning,
                    },
                  })
                  .catch((error) =>
                    showToast({
                      title: language.t("prompt.toast.replayReasoningFailed.title"),
                      description: composerErrorMessage(language, error),
                    }),
                  )
              },
            }
          : undefined,
      submit: {
        available,
        stopping: () => stopping,
        held: () => submitView.held,
        busy: () => submitView.busy,
        canSubmit: () => submitView.canSubmit,
        working: adapter.working,
        queue: options?.queue,
        quote:
          adapter.kind === "active-session"
            ? {
                available: () =>
                  available() &&
                  !adapter.controls().model.loading &&
                  submitView.canSubmit &&
                  !options?.queue?.undoing(),
                delivery: () => (adapter.working() ? (options?.queue?.alternate() ?? "steer") : undefined),
                onSubmit: submission.submitQuote,
              }
            : undefined,
        onSubmit: (submitOptions) => {
          if (!available()) return
          const queue = options?.queue
          if (queue?.undoing()) return

          // Confirming an edit re-admits the queued prompt instead of sending
          // the composer value as a new prompt. Enter keeps it queued in
          // place; the alternate action sends it as a steer.
          if (queue?.editing()) {
            queue.confirmEdit(submitOptions?.alternate ? "steer" : "queue")
            return
          }
          void submission.submit(new Event("submit"), submitOptions)
        },
        onStop: () => void submission.stop(),
      },
    },
  })
  Object.defineProperty(controller, "model", {
    get: () => adapter.controls().model,
  })
  command.register("composer-editor", () => [
    {
      id: "file.attach",
      title: language.t("prompt.action.attachFile"),
      category: language.t("command.category.file"),
      keybind: "mod+u",
      editable: true,
      disabled: controller.state.mode !== "normal",
      onSelect: () => controller.attach(),
    },
    {
      id: "prompt.mode.toggle",
      title: language.t("command.prompt.mode.toggle"),
      category: language.t("command.category.session"),
      keybind: "mod+shift+x",
      onSelect: () =>
        void controller.dispatch({
          type: controller.state.mode === "normal" ? "mode.shell" : "mode.normal",
        }),
    },
    {
      id: "prompt.mode.shell",
      title: language.t("command.prompt.mode.shell"),
      category: language.t("command.category.session"),
      disabled: controller.state.mode === "shell",
      onSelect: () =>
        void controller.dispatch({
          type: "mode.shell",
        }),
    },
    {
      id: "prompt.mode.normal",
      title: language.t("command.prompt.mode.normal"),
      category: language.t("command.category.session"),
      disabled: controller.state.mode === "normal",
      onSelect: () =>
        void controller.dispatch({
          type: "mode.normal",
        }),
    },
  ])

  // SAFETY: the `model` getter defined on the controller above completes `ComposerModel`.
  return controller as ComposerModel
}
function composerErrorMessage(language: ReturnType<typeof useLanguage>, cause: unknown) {
  if (Predicate.hasProperty(cause, "message") && Predicate.isString(cause.message)) return cause.message
  if (
    Predicate.hasProperty(cause, "data") &&
    Predicate.hasProperty(cause.data, "message") &&
    Predicate.isString(cause.data.message) &&
    cause.data.message
  )
    return cause.data.message
  return language.t("common.requestFailed")
}
function openComment(
  item: {
    path: string
    commentID?: string
    commentOrigin?: "review" | "file"
  },
  links: Links,
  session: MountedSession | undefined,
  files: ReturnType<typeof useFile>,
  comments: ReturnType<typeof useComments>,
) {
  if (!item.commentID) return
  const focus = {
    file: item.path,
    id: item.commentID,
  }
  comments.setActive(focus)
  const queueFocus = (attempts = 6) => {
    requestAnimationFrame(() => {
      comments.setFocus({
        ...focus,
      })
      if (attempts <= 0) return
      requestAnimationFrame(() => {
        const current = comments.focus()
        if (current?.file === focus.file && current.id === focus.id) queueFocus(attempts - 1)
      })
    })
  }

  // The plugin that owns the comment's origin reveals it (the review diff or a file tab), keeping the conversation.
  links.open({
    href: item.path,
    origin: item.commentOrigin,
    exact: true,
    background: true,
    session,
  })
  if (item.commentOrigin === "review") return queueFocus()
  void Promise.resolve(files.load(item.path)).finally(() => queueFocus())
}
function firstWord(query: string) {
  return query.toLowerCase().split(" ")[0] ?? ""
}
