/** @jsxImportSource react */
import { Component, useEffect, useRef, useState, type ReactNode } from "react"
import { useParams } from "react-router"
import type { ParentProps } from "@aicraft/ui/react"
import { DataProvider } from "@aicraft/session-ui/context"
import { DialogHost } from "@aicraft/ui/context/dialog"
import { SessionUserMessage } from "@aicraft/session-ui/message"
import { TextShimmer } from "@aicraft/ui/text-shimmer"
import { isFallbackTitle } from "@aicraft/util/session-title-fallback"
import { CommentsProvider } from "@/composer/comments"
import { readPromptPresentation } from "@/composer/comment-note"
import { FileProvider } from "@/workspaces/files/model"
import { LocationProvider, useWorkspaceLocation } from "@/workspaces/location"
import { ModelsProvider } from "@/providers/models/models"
import { useProviders } from "@/providers/catalog/providers"
import { useLanguage } from "@/runtime/i18n/language"
import { useNotification } from "@/shell/notifications/notification"
import { ComposerPersistenceProvider } from "@/composer/persistence"
import { useData, useServer } from "@/runtime/server/current"
import { ServerConnection } from "@/runtime/server/registry"
import { useSettings } from "@/settings/model"
import { SessionUIProvider } from "@/shell/routes/session-ui-provider"
import { useTabs, type PendingSession } from "@/shell/tabs/tabs"
import { requireServerKey } from "@/shell/routes/session"
import { ErrorPage } from "@/shell/errors/error"
import { useSessionModel } from "./model"
import { SessionPanelFrame } from "./session-frame"
import { SessionIdentityHeader } from "./session-identity-header"
import { ServerUnavailablePanel } from "./server-unavailable-panel"
import { SessionErrorFallback, SessionNotFoundPanel } from "./route-error"
import { sessionRouteView } from "./resolution-machine"
import { useSessionResolution } from "./session-resolution"
import { SessionScreenView } from "./screen"
import { PreparingComposer } from "./preparing-composer"
import "./session-pending.css"

// Design 17: a resolution faster than this shows the session directly, without flashing the skeleton.
const PENDING_SKELETON_DELAY_MS = 400

/**
 * The routed session. Every session tab on one server shares this component, so `params.id` changes in
 * place; each change is a new target for the resolution machine below.
 */
export function TargetSessionRouteContent() {
  const params = useParams<{ serverKey: string; id: string }>()
  const data = useData()
  const server = useServer()
  const tabs = useTabs()
  const sessionID = params.id
  const directory = sessionID ? data.session.get(sessionID)?.location.directory : undefined
  const pending = sessionID ? tabs.pendingSession(server.key, sessionID) : undefined
  const serverKey = params.serverKey ? requireServerKey(params.serverKey) : undefined

  return (
    <>
      <MarkSessionViewed sessionID={sessionID} />
      <SessionDocumentTitle sessionID={sessionID} />
      <ModelsProvider directory={directory}>
        <SessionRouteErrorBoundary sessionID={sessionID} serverKey={serverKey}>
          {sessionID && pending ? (
            <PreparingSession sessionID={sessionID} pending={pending} />
          ) : (
            <ResolvedTargetSessionRoute />
          )}
        </SessionRouteErrorBoundary>
      </ModelsProvider>
    </>
  )
}

function PreparingSession(props: { sessionID: string; pending: PendingSession }) {
  const language = useLanguage()
  const providers = useProviders(() => props.pending.draft.directory)
  const settings = useSettings()
  const { status, preparingMcp } = props.pending.view()

  return (
    <SessionStatePanel>
      <DataProvider
        directory={props.pending.draft.directory}
        agents={settings.visibility.customAgents}
        data={{
          session: [],
          session_status: {},
          session_diff: {},
          provider: {
            all: providers.all(),
            default: providers.default(),
            connected: [],
          },
        }}
      >
        <div data-component="session-preparing" data-scrollable className="min-h-0 flex-1 overflow-y-auto">
          <SessionIdentityHeader sessionID={props.sessionID} />
          <div className="mx-auto w-full min-w-0 px-4 pb-5 md:max-w-session md:px-6">
            <SessionUserMessage
              sessionID={props.sessionID}
              message={props.pending.message}
              comments={readPromptPresentation(props.pending.message.metadata)?.comments}
              historicalAgent={props.pending.selection.agent}
              historicalModel={{
                id: props.pending.selection.model.modelID,
                providerID: props.pending.selection.model.providerID,
                variant: props.pending.selection.variant,
              }}
            />
            <div
              role="status"
              className="mt-3 flex flex-col gap-1 text-[15px] font-medium leading-[var(--line-height-compact)] text-v2-text-text-muted"
            >
              <TextShimmer text={language.t(status)} active />
              <span className="text-[13px] font-[400] text-v2-text-text-faint">
                {language.t(preparingMcp ? "session.new.preparing.mcp" : "session.new.preparing.description")}
              </span>
            </div>
          </div>
        </div>
        <PreparingComposer pending={props.pending} />
      </DataProvider>
    </SessionStatePanel>
  )
}

/**
 * Catches render crashes only; resolution never throws.
 *
 * Every session tab on a server shares the route, so a crash belongs to one target and clears when the
 * tab changes.
 */
function SessionRouteErrorBoundary(
  props: ParentProps<{
    sessionID?: string
    serverKey?: ServerConnection.Key
  }>,
) {
  return (
    <RenderErrorBoundary
      fallback={(error, reset) => (
        <ResetOnTargetChange serverKey={props.serverKey} sessionID={props.sessionID} reset={reset}>
          <SessionStatePanel>
            <SessionErrorFallback error={error} sessionID={props.sessionID} serverKey={props.serverKey} />
          </SessionStatePanel>
        </ResetOnTargetChange>
      )}
    >
      {props.children}
    </RenderErrorBoundary>
  )
}

/** React's error boundary: a class, because only a class component can catch a render error. */
class RenderErrorBoundary extends Component<
  { fallback: (error: Error, reset: () => void) => ReactNode; children?: ReactNode },
  { error: Error | undefined }
> {
  // SAFETY: the state starts empty; React writes the caught error before the first fallback render.
  state = { error: undefined as Error | undefined }
  static getDerivedStateFromError(error: Error) {
    return { error }
  }
  reset = () => this.setState({ error: undefined })
  render() {
    if (this.state.error === undefined) return this.props.children

    return this.props.fallback(this.state.error, this.reset)
  }
}

/** Clears a caught render error when the route moves to another session or server. */
function ResetOnTargetChange(props: {
  serverKey?: ServerConnection.Key
  sessionID?: string
  reset: () => void
  children: ReactNode
}) {
  const reset = props.reset
  const target = `${props.serverKey ?? ""}\0${props.sessionID ?? ""}`
  // The first fallback mount is the catch itself, not a target change: resetting there retried the
  // crash it just caught, which threw again, so the subtree remounted about once a second.
  const caught = useRef(target)
  useEffect(() => {
    if (caught.current === target) return
    caught.current = target
    reset()
  }, [target, reset])

  return <>{props.children}</>
}

function ResolvedTargetSessionRoute() {
  const params = useParams<{ id: string }>()
  const server = useServer()
  const tabs = useTabs()
  const data = useData()

  const resolution = useSessionResolution(params.id, () => data.session, {
    children: true,
    connected: () => server.ctx.sdk.connection.status() === "connected",
  })

  const view = sessionRouteView(resolution.state, server.health)
  const sessionID = params.id

  const closeTab = () => {
    if (!sessionID) return
    tabs.removeSessionTab({ server: server.key, sessionId: sessionID })
  }

  if (view.type === "incompatible")
    return (
      <SessionStatePanel>
        <ServerUnavailablePanel reason="incompatible" onClose={closeTab} />
      </SessionStatePanel>
    )

  // The providers read the directory, so the ready branch is the only one that mounts them.
  if (view.type === "ready")
    return (
      <LocationProvider directory={view.session.location.directory}>
        <SessionUIProvider directory={view.session.location.directory} server={server.key}>
          <TargetSessionPage />
        </SessionUIProvider>
      </LocationProvider>
    )

  if (view.type === "not-found" && sessionID)
    return (
      <SessionStatePanel>
        <SessionNotFoundPanel sessionID={sessionID} serverKey={server.key} onRetry={resolution.retry} />
      </SessionStatePanel>
    )

  if (view.type === "error")
    return (
      <SessionStatePanel>
        <ErrorPage error={view.error} />
      </SessionStatePanel>
    )

  if (view.type === "unreachable")
    return (
      <SessionStatePanel>
        <ServerUnavailablePanel reason="unreachable" onClose={closeTab} />
      </SessionStatePanel>
    )

  if (view.type === "resolving" && sessionID) return <PendingSessionState sessionID={sessionID} />

  return null
}

function TargetSessionPage() {
  const location = useWorkspaceLocation()
  const directory = location().directory

  // These providers select scoped state through retained inputs and bounded caches, so their owners stay
  // alive while navigating between sessions on this server. Keyed by the directory, because the file
  // tree, the read cache and the comment context are bound to one directory.
  // The dialog host sits inside them: a dialog opened from this page reads the file tree (the command
  // palette's file search), and the outer host only reaches the providers above this page.
  return (
    <FileProvider key={directory}>
      <ComposerPersistenceProvider>
        <CommentsProvider>
          <DialogHost>
            <SessionPage />
          </DialogHost>
        </CommentsProvider>
      </ComposerPersistenceProvider>
    </FileProvider>
  )
}

function SessionPage() {
  const session = useSessionModel()

  return <SessionScreenView session={session} />
}

function PendingSessionState(props: { sessionID: string }) {
  return (
    <SessionStatePanel>
      <div data-component="session-pending" data-scrollable className="min-h-0 flex-1 overflow-y-auto">
        <SessionIdentityHeader sessionID={props.sessionID} />
        <SessionPendingSkeleton />
      </div>
    </SessionStatePanel>
  )
}

/** The deep-linked session is still resolving: show the timeline's shape, not an empty panel. */
function SessionPendingSkeleton() {
  const [revealed, setRevealed] = useState(false)
  useEffect(() => {
    const timer = setTimeout(() => setRevealed(true), PENDING_SKELETON_DELAY_MS)

    return () => clearTimeout(timer)
  }, [])

  return (
    <div
      aria-hidden="true"
      data-component="session-pending-skeleton"
      data-visible={revealed || undefined}
      className="mx-auto w-full min-w-0 px-4 pb-5 pt-3 md:max-w-session md:px-6"
    >
      <div className="flex flex-col gap-3">
        <span className="h-16 w-full rounded-[8px] bg-v2-background-bg-layer-02" />
        <span className="h-3 w-full rounded-[4px] bg-v2-background-bg-layer-02" />
        <span className="h-3 w-11/12 rounded-[4px] bg-v2-background-bg-layer-02" />
        <span className="h-3 w-2/3 rounded-[4px] bg-v2-background-bg-layer-02" />
      </div>
    </div>
  )
}

function SessionStatePanel(props: ParentProps) {
  return (
    <div className="flex min-h-0 flex-1 ps-0 pe-[var(--shell-inline-inset,8px)] pb-[var(--shell-bottom-inset,8px)] pt-[var(--shell-top-inset,8px)]">
      <SessionPanelFrame raised>{props.children}</SessionPanelFrame>
    </div>
  )
}

/** Reports the session as viewed, but only from a focused window. */
function MarkSessionViewed(props: { sessionID?: string }) {
  const notification = useNotification()
  const [focused, setFocused] = useState(() => document.hasFocus())
  useEffect(() => {
    const update = () => setFocused(document.hasFocus())
    window.addEventListener("focus", update)
    window.addEventListener("blur", update)
    document.addEventListener("visibilitychange", update)

    return () => {
      window.removeEventListener("focus", update)
      window.removeEventListener("blur", update)
      document.removeEventListener("visibilitychange", update)
    }
  }, [])

  // Viewed state is shared by every client, so only a focused window reports what its user has seen.
  useEffect(() => {
    if (!props.sessionID || !focused) return
    notification.session.markViewed(props.sessionID)
  }, [props.sessionID, focused, notification])

  return null
}

/** Browser tabs and desktop windows are otherwise indistinguishable, so name them after the open session. */
function SessionDocumentTitle(props: { sessionID?: string }) {
  const data = useData()
  const title = props.sessionID ? data.session.get(props.sessionID)?.title : undefined
  const name = isFallbackTitle(title) ? undefined : title
  useEffect(() => {
    document.title = name ? `${name} · AI Craft` : "AI Craft"

    return () => {
      document.title = "AI Craft"
    }
  }, [name])

  return null
}
