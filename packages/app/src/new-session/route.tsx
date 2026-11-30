/** @jsxImportSource react */
import { Navigate, useSearchParams } from "react-router"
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
  const [search] = useSearchParams()
  const draftId = search.get("draftId") ?? undefined
  const tabs = useTabs()

  // A promoted draft leaves the store before the session navigation prepareSession commits. Navigating
  // Home inside that window races the session route for the router's single transition slot and can strand
  // the view on Home with the session URL, so only a draft no promotion still claims falls back.
  const draft = tabs.store.find((tab): tab is DraftTab => tab.type === "draft" && tab.draftID === draftId)
  if (draft) return <DraftPage draft={draft} />
  return tabs.ready() && !tabs.promotionHoldsDraft(draftId) ? <Navigate to="/" /> : null
}

/** The draft page with its server and data providers, for the route and for Home, which shows it in place. */
export function DraftPage(props: { draft: DraftTab }) {
  const global = useGlobal()
  // 服务器注册表异步就绪；冻结首帧会让草稿页永远找不到自己的连接而白屏。
  const conn = global.servers.list().find((item) => ServerConnection.key(item) === props.draft.server)
  if (!conn) return null
  return (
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
            <DraftProviders directory={props.draft.directory}>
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
function DraftProviders(props: ParentProps<{ directory: string }>) {
  return (
    // Keyed by the directory: the file tree, the read cache and the comment context are bound to one directory, and
    // the draft can be moved to another project without remounting this page.
    <FileProvider key={props.directory}>
      <ComposerPersistenceProvider>
        <CommentsProvider>{props.children}</CommentsProvider>
      </ComposerPersistenceProvider>
    </FileProvider>
  )
}
