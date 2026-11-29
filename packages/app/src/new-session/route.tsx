/** @jsxImportSource react */
import { Navigate, useSearchParams } from "react-router"
import { useMemo } from "react"
import { ParentProps, ErrorBoundary } from "@aicraft/ui/react"
import { CommentsProvider } from "@/composer/comments"
import { FileProvider } from "@/workspaces/files/model"
import { useGlobal } from "@/runtime/server/runtime"
import { LocationProvider } from "@/workspaces/location"
import { ModelsProvider } from "@/providers/models/models"
import { ComposerPersistenceProvider } from "@/composer/persistence"
import { ServerProvider, useServer } from "@/runtime/server/current"
import { ServerConnection } from "@/runtime/server/registry"
import { isServerIncompatible } from "@/runtime/server/health-machine"
import { useTabs, type DraftTab } from "@/shell/tabs/tabs"
import { SessionUIProvider } from "@/shell/routes/session-ui-provider"
import NewSession from "@/new-session/screen"
import { ServerSignedOutPanel, ServerUnavailablePanel } from "@/session/server-unavailable-panel"
import { ErrorPage } from "@/shell/errors/error"
import { SessionPanelFrame, SessionRouteFrame } from "@/session/session-frame"
export function DraftRoute() {
  const [search] = useSearchParams<{
    draftId?: string
  }>()
  const tabs = useTabs()

  // A promoted draft leaves the store before the session navigation prepareSession commits. Navigating
  // Home inside that window races the session route for the router's single transition slot and can strand
  // the view on Home with the session URL, so only a draft no promotion still claims falls back.
  return tabs.store.find((tab): tab is DraftTab => tab.type === "draft" && tab.draftID === search.draftId) ? (
    <DraftPage
      draft={tabs.store.find((tab): tab is DraftTab => tab.type === "draft" && tab.draftID === search.draftId)}
    />
  ) : (
    tabs.ready() && !tabs.promotionHoldsDraft(search.draftId) && <Navigate href="/" />
  )
}

/** The draft page with its server and data providers, for the route and for Home, which shows it in place. */
export function DraftPage(props: { draft: DraftTab }) {
  const global = useGlobal()
  const conn = useMemo(
    () => global.servers.list().find((item) => ServerConnection.key(item) === props.draft.server),
    [],
  )
  return (
    `${props.draft.server}\0${props.draft.directory}` &&
    conn && (
      <ServerProvider
        conn={conn}
        signedOut={
          <SessionRouteFrame padded>
            <SessionPanelFrame raised>
              <ServerSignedOutPanel conn={conn} />
            </SessionPanelFrame>
          </SessionRouteFrame>
        }
      >
        <ResolvedDraftContent draft={props.draft} />
      </ServerProvider>
    )
  )
}
function ResolvedDraftContent(props: { draft: DraftTab }) {
  const server = useServer()
  const tabs = useTabs()
  return !isServerIncompatible(server.health) ? (
    <ErrorBoundary
      fallback={(error) => (
        <SessionRouteFrame padded>
          <SessionPanelFrame raised>
            <ErrorPage error={error} />
          </SessionPanelFrame>
        </SessionRouteFrame>
      )}
    >
      <ModelsProvider directory={props.draft.directory}>
        <LocationProvider directory={props.draft.directory}>
          <SessionUIProvider directory={props.draft.directory} server={props.draft.server}>
            <DraftProviders>
              <NewSession draftId={props.draft.draftID} />
            </DraftProviders>
          </SessionUIProvider>
        </LocationProvider>
      </ModelsProvider>
    </ErrorBoundary>
  ) : (
    <SessionRouteFrame padded>
      <SessionPanelFrame raised>
        <ServerUnavailablePanel
          reason="incompatible"
          onClose={() => {
            const index = tabs.store.findIndex((tab) => tab.type === "draft" && tab.draftID === props.draft.draftID)
            if (index !== -1) tabs.closeTab(index)
          }}
        />
      </SessionPanelFrame>
    </SessionRouteFrame>
  )
}

// The draft page only renders the prompt composer.
// FileProvider and CommentsProvider stay because Composer uses file search and comment context.
function DraftProviders(props: ParentProps) {
  return (
    <FileProvider>
      <ComposerPersistenceProvider>
        <CommentsProvider>{props.children}</CommentsProvider>
      </ComposerPersistenceProvider>
    </FileProvider>
  )
}
