/** @jsxImportSource react */
import { useNavigate } from "react-router"
import { base64Encode } from "@aicraft/util/encode"
import { useComposerState } from "@/composer/persistence"
import { extractPromptContext, extractPromptFromMessage } from "@/composer/prompt"
import { useLanguage } from "@/runtime/i18n/language"
import { useServerSDK } from "@/runtime/server/client"
import { useData, useServer } from "@/runtime/server/current"
import { showToast } from "@/shell/notifications/toast"
import { sessionHref } from "@/shell/routes/session"
import { createWorktree } from "@/workspaces/create"
import { useWorkspaceLocation } from "@/workspaces/location"

/**
 * Forks a session before one of its prompts: the new session keeps the history above the prompt, opens, and has the
 * prompt back in its composer to edit and send. Resolves to whether the fork opened.
 */
export function useSessionFork() {
  const navigate = useNavigate()
  const data = useData()
  const serverSDK = useServerSDK()
  const location = useWorkspaceLocation()
  const prompt = useComposerState()
  const language = useLanguage()
  const server = useServer()

  return async (input: { sessionID: string; messageID: string }) => {
    const message = data.session.message.get(input.sessionID, input.messageID)

    if (message?.type !== "user") return false

    const restored = extractPromptFromMessage(message, {
      directory: location().directory,
      attachmentName: language.t("common.attachment"),
      sessionTitle: (id) => data.session.get(id)?.title,
    })

    const context = extractPromptContext(message, {
      directory: location().directory,
    })

    const dir = base64Encode(location().directory)

    return serverSDK.api.session
      .fork({
        sessionID: input.sessionID,
        before: input.messageID,
      })
      .then((forked) => {
        data.session.remember(forked)

        const target = prompt.capture({
          dir,
          id: forked.id,
        })

        target.set(restored)
        target.context.replace([...context.comments, ...context.files])
        navigate(sessionHref(server.key, forked.id))

        return true
      })
      .catch((cause: unknown) => {
        const message = cause instanceof Error ? cause.message : String(cause)
        showToast({
          title: language.t("common.requestFailed"),
          description: message,
        })

        return false
      })
  }
}

/**
 * Forks a session after one of its replies into a fresh worktree: the new session keeps the history through that reply,
 * opens in its own checkout, and leaves the composer empty so the user continues from there.
 */
export function useSessionForkAfter() {
  const navigate = useNavigate()
  const data = useData()
  const serverSDK = useServerSDK()
  const location = useWorkspaceLocation()
  const server = useServer()
  const language = useLanguage()

  return async (input: { sessionID: string; messageID: string }) => {
    const messages = data.session.message.list(input.sessionID)
    const position = messages.findIndex((message) => message.id === input.messageID)

    if (position === -1) return false

    // `before` copies the history above a message, so the next message keeps this reply and drops the rest. The last
    // reply has no next message, and `through` copies the full history.
    const next = messages[position + 1]
    const directory = location().directory

    const project = data.location.info({
      directory,
    })?.project

    let worktree: string | undefined
    let forked: Awaited<ReturnType<typeof serverSDK.api.session.fork>> | undefined

    try {
      // The checkout is created before the fork: a directory that cannot hold a worktree fails while there is still
      // nothing to undo, so a reported failure never leaves a branch behind.
      worktree = await createWorktree({
        api: serverSDK.api,
        data,
        directory: project?.canonical ?? directory,
        project,
      })

      forked = await serverSDK.api.session.fork(
        next
          ? {
              sessionID: input.sessionID,
              before: next.id,
            }
          : {
              sessionID: input.sessionID,
            },
      )

      data.session.remember(forked)
      await serverSDK.api.session.move({
        sessionID: forked.id,
        directory: worktree,
      })
      navigate(sessionHref(server.key, forked.id))

      return true
    } catch (cause: unknown) {
      // The checkout exists but the session did not land in it: remove it so a failed action changes nothing.
      if (worktree && project)
        void serverSDK.api.worktree
          .remove({
            projectID: project.id,
            directory: worktree,
            force: false,
          })
          .catch(() => undefined)

      // The fork exists but never moved: remove it too, so a failed fork leaves no session behind in the old directory.
      if (forked) void serverSDK.api.session.remove({ sessionID: forked.id }).catch(() => undefined)
      const message = cause instanceof Error ? cause.message : String(cause)
      showToast({
        title: language.t(worktree ? "common.requestFailed" : "prompt.toast.worktreeCreateFailed.title"),
        description: message,
      })

      return false
    }
  }
}
