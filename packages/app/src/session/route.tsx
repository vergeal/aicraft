/** @jsxImportSource react */
import { Component, useEffect, useRef, useState, type ReactNode } from "react"
import { useParams } from "react-router"
import type { ParentProps } from "@aicraft/ui/react"
import { DataProvider } from "@aicraft/session-ui/context"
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
import { useSettingsCommand } from "@/settings/command"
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
import { useSessionKey } from "./session-layout"
import { CachedSessionRouteView, setSelectedSessionKey } from "./route-view-cache"
import { SessionScreenView } from "./screen"
import { PreparingComposer } from "./preparing-composer"
import "./session-pending.css"

// Design 17: a resolution faster than this shows the session directly, without flashing the skeleton.
const PENDING_SKELETON_DELAY_MS = 400

export function TargetSessionRouteContent() {

  const params = useParams<{ serverKey: string; id: string }>()
  const data = useData()
  const server = useServer()
  const tabs = useTabs()
  const directory = data.session.get(params.id ?? "")?.location.directory
  const pending = params.id ? tabs.pendingSession(server.key, params.id) : undefined
  return (
    <>
      <MarkSessionViewed sessionID={params.id} />
      <SessionDocumentTitle sessionID={params.id} />
      <ModelsProvider directory={directory}>
        <TargetSessionSettingsCommand />
        <SessionRouteErrorBoundary
          sessionID={params.id}
          serverKey={params.serverKey ? requireServerKey(params.serverKey) : undefined}
        >
          {params.id && pending ? (
            <PreparingSession sessionID={params.id} pending={pending} />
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

function TargetSessionSettingsCommand() {
  useSettingsCommand()
  return null
}

// Session resolution never throws; this only catches render crashes. Every session tab on a server shares the route,
// so a crash belongs to one target and clears when the tab changes.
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
  { fallback: (error: unknown, reset: () => void) => ReactNode; children?: ReactNode },
  { error: unknown }
> {
  state = { error: undefined as unknown }
  static getDerivedStateFromError(error: unknown) {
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
  // The first fallback mount is the catch itself, not a target change: resetting there retried the crash it just caught,
  // and that retry threw again, so the subtree remounted about once a second.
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
  const resolution = useSessionResolution(
    params.id,
    () => data.session,
    {
      children: true,
      connected: () => server.ctx.sdk.connection.status() === "connected",
    },
  )
  const view = sessionRouteView(resolution.state, server.health)

  // Kept once the session leaves `ready`: the session providers can still read it while the route swaps them out.
  const lastDirectory = useRef<string>(undefined)
  if (view.type === "ready") lastDirectory.current = view.session.location.directory
  const directory = lastDirectory.current

  const closeTab = () => {
    if (!params.id) return
    tabs.removeSessionTab({
      server: server.key,
      sessionId: params.id,
    })
  }

  if (view.type === "incompatible")
    return (
      <SessionStatePanel>
        <ServerUnavailablePanel reason="incompatible" onClose={closeTab} />
      </SessionStatePanel>
    )

  // Not keyed inside the cached view: the screen and its providers survive tab switches through the route view cache
  // below, which reads each session through retained inputs instead of remounting.
  if (view.type === "ready") {
    if (directory === undefined) return null
    return (
      <LocationProvider directory={directory}>
        <ReadySessionRouteView directory={directory} serverKey={server.key} />
      </LocationProvider>
    )
  }

  if (view.type === "not-found" && params.id)
    return (
      <SessionStatePanel>
        <SessionNotFoundPanel sessionID={params.id} serverKey={server.key} onRetry={resolution.retry} />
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

  if (view.type === "resolving" && params.id) return <PendingSessionState sessionID={params.id} />
  return null
}

// The router keys its outlet by path, so this component itself is rebuilt on every session switch. It hands the heavy
// subtree to the route view cache: the first mount renders it into a detached root, later switches to the same session
// just move that DOM back in.
function ReadySessionRouteView(props: { directory: string; serverKey: ServerConnection.Key }) {

  const { sessionKey } = useSessionKey()

  // Announce the activation after the DOM is in the document: landing that starts before insertion reads zero scroll
  // heights from the detached tree, which placed the view wrong and jumped it after the move. Clearing on cleanup makes
  // a return to the same session re-arm its restore.
  useEffect(() => {
    setSelectedSessionKey(sessionKey)
    return () => setSelectedSessionKey(undefined)
  }, [sessionKey])
  return (
    <CachedSessionRouteView
      key={sessionKey}
      render={() => (
        <SessionUIProvider directory={props.directory} server={props.serverKey}>
          <TargetSessionPage />
        </SessionUIProvider>
      )}
    />
  )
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

// The deep-linked session is still resolving: show the timeline's shape instead of an empty panel, so the wait reads as
// loading rather than a black screen.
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

function TargetSessionPage() {

  const location = useWorkspaceLocation()
  return (
    // These providers select their scoped state through retained inputs and bounded caches, so keep their owners alive
    // while navigating between sessions on this server. Keyed by the directory, because the file tree, the read
    // cache and the comment context are all bound to one directory: a session in another workspace must not browse
    // the one the panel happened to open with.
    <FileProvider key={location().directory}>
      <ComposerPersistenceProvider>
        <CommentsProvider>
          <SessionPage />
        </CommentsProvider>
      </ComposerPersistenceProvider>
    </FileProvider>
  )
}

function SessionPage() {

  const session = useSessionModel()
  return <SessionScreenView session={session} />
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

  // Viewed state is shared by every client, so only a focused window reports what its user has seen. markViewed reads
  // the session's idle watermark, so a turn finishing while it stays open re-runs this.
  useEffect(() => {
    if (!props.sessionID || !focused) return
    notification.session.markViewed(props.sessionID)
  }, [props.sessionID, focused, notification])
  return null
}

// Browser tabs and desktop windows are otherwise indistinguishable, so name them after the open session.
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
