/** @jsxImportSource react */
import { useEffect, useRef } from "react"
import { Schema } from "effect"
import { isSessionNotFoundError, type SessionInfo } from "@aicraft/client/promise"
import type { ServerSDK } from "@/runtime/server/client"
import type { Data } from "@aicraft/client/solid"
import { usePlatform } from "@/runtime/platform/platform"
import { useLanguage } from "@/runtime/i18n/language"
import { projectSettingsKey, useSettings } from "@/settings/model"
import { Persist, usePersisted, removePersisted } from "@/runtime/persistence/storage"
import { Persistence } from "@/runtime/persistence/schema"
import { playSoundById } from "@/shell/notifications/sound"
import type { createNotificationCoordinator } from "@/shell/notifications/coordinator"
import { ServerConnection } from "@/runtime/server/registry"
import { sessionIDHasOpenTab, useTabs } from "@/shell/tabs/tabs"
import { useServer } from "@/runtime/server/current"
import {
  INITIAL_LEGACY_MIGRATION_STATE,
  INITIAL_VIEW_REPORT_STATE,
  isSessionUnread,
  selectLegacyHiddenReports,
  selectSessionUnread,
  transitionLegacyMigration,
  transitionViewReport,
  type LegacyMigrationEvent,
  type LegacyViewReport,
  type ViewReportEvent,
  type ViewReportState,
} from "@/shell/notifications/machine"
type NotificationTabs = Pick<ReturnType<typeof useTabs>, "addSessionTab" | "rememberSessionRoute" | "select">
const requestTitles = {
  permission: "notification.permission.title",
  question: "notification.question.title",
  "mcp-elicitation": "notification.elicitation.title",
  "websearch.provider": "notification.permission.title",
} as const
export function openNotificationSession(tabs: NotificationTabs, server: ServerConnection.Key, sessionID: string) {
  const tab = tabs.addSessionTab({
    server,
    sessionId: sessionID,
  })
  if (tab.type !== "session") return
  tabs.rememberSessionRoute(tab, sessionID)
  tabs.select(tab)
}

// Only direct children: a grandchild reports to its own parent, so waiting on it could mean no sound at all. Running
// shells don't count, or a session with a dev server running would never play one.
function hasRunningChild(data: Data, sessionID: string) {
  return data.session.family(sessionID).some((child) => {
    if (child === sessionID) return false
    const session = data.session.get(child)
    return session?.parentID === sessionID && session.subagent === true && data.session.status(child) === "running"
  })
}

// The list Desktop kept before unread state moved to the server. Until its viewed state reaches the server, unread
// state still honours it, so sessions read here don't light up while the server catches up.
const LegacyNotificationStore = Persistence.struct({
  list: Schema.optional(
    Persistence.array(
      Persistence.struct({
        session: Schema.optional(Schema.String),
        viewed: Schema.Boolean,
      }),
    ),
  ),
  // When this client first found the list. Sessions that went idle later are new, whatever the list says.
  started: Schema.optional(Schema.Finite),
})
const LEGACY_MIGRATION_PAGE = 200
const LEGACY_MIGRATION_CONCURRENCY = 4
export function useServerNotificationState(input: {
  sdk: ServerSDK
  data: Data
  key: ServerConnection.Key
  coordinator: ReturnType<typeof createNotificationCoordinator>
}) {
  const platform = usePlatform()
  const settings = useSettings()
  const language = useLanguage()
  const tabs = useTabs()
  const connected = input.sdk.connection.status() === "connected"
  const connectedRef = useRef(connected)
  connectedRef.current = connected
  /*
   * Cross-render state of the two machines: the per-root view reports, their retry timers, the legacy migration's
   * phase and its run. Solid kept these in a factory body that ran once; React's body runs on every render, so they
   * live in `owned`.
   */
  const owned = useRef<
    | {
        disposed: { value: boolean }
        reports: Map<string, ViewReportState>
        reportTimers: Map<string, ReturnType<typeof setTimeout>>
        legacyState: { current: typeof INITIAL_LEGACY_MIGRATION_STATE }
        legacyRun: { current: AbortController | undefined }
      }
    | undefined
  >(undefined)
  if (!owned.current)
    owned.current = {
      disposed: { value: false },
      reports: new Map(),
      reportTimers: new Map(),
      legacyState: { current: INITIAL_LEGACY_MIGRATION_STATE },
      legacyRun: { current: undefined },
    }
  const { disposed, reports, reportTimers, legacyState, legacyRun } = owned.current
  const dispatchView = (root: string, event: ViewReportEvent) => {
    const result = transitionViewReport(reports.get(root) ?? INITIAL_VIEW_REPORT_STATE, event)
    reports.set(root, result.state)
    result.effects.forEach((effect) => {
      if (effect.type === "forget") {
        input.data.session.forget(root)
        return
      }
      clearTimeout(reportTimers.get(root))
      reportTimers.delete(root)
      if (effect.type === "send.cancel") return
      if (effect.delayMs === 0) {
        sendView(root, effect)
        return
      }
      reportTimers.set(
        root,
        setTimeout(() => {
          reportTimers.delete(root)
          sendView(root, effect)
        }, effect.delayMs),
      )
    })
  }
  const sendView = (
    root: string,
    effect: {
      idle: number
      attempt: number
    },
  ) =>
    void input.sdk.api.session
      .view({
        sessionID: root,
        idle: effect.idle,
      })
      .then(
        () =>
          dispatchView(root, {
            type: "report.succeeded",
            attempt: effect.attempt,
          }),
        (error) =>
          dispatchView(root, {
            type: "report.failed",
            attempt: effect.attempt,
            notFound: isSessionNotFoundError(error),
          }),
      )
  const legacyTarget = Persist.serverGlobal(input.sdk.scope, "notification")
  const [legacy, setLegacy, , legacyReady] = usePersisted(legacyTarget, LegacyNotificationStore, {}, platform)
  // The migration's phase is data-layer state: it drives effects, and no component renders it.
  const discovered = Date.now()
  const dispatchLegacy = (event: LegacyMigrationEvent) => {
    const previous = legacyState.current
    const result = transitionLegacyMigration(previous, event)
    legacyState.current = result.state
    result.effects.forEach((effect) => {
      if (effect.type === "persist.started") {
        setLegacy("started", effect.started)
        return
      }
      if (effect.type === "persist.remove") {
        removePersisted(legacyTarget, platform)
        return
      }
      legacyRun.current?.abort()
      legacyRun.current = undefined
      if (effect.type === "run.cancel") return
      const controller = new AbortController()
      const timer = setTimeout(
        () =>
          void migrateLegacy(controller.signal).then(
            () =>
              dispatchLegacy({
                type: "run.succeeded",
                attempt: effect.attempt,
              }),
            () =>
              dispatchLegacy({
                type: "run.failed",
                attempt: effect.attempt,
              }),
          ),
        effect.delayMs,
      )
      controller.signal.addEventListener("abort", () => clearTimeout(timer))
      legacyRun.current = controller
    })
  }

  // Carry the old list's viewed state to the server in the background: page through every root session and report
  // the ones the server has unread but this client shows read. Then delete the list. Reports already made are
  // skipped on a retry because the server then has them read.
  const migrateLegacy = async (signal: AbortSignal) => {
    let cursor: string | undefined
    for (;;) {
      const page = await input.sdk.api.session.list({
        limit: LEGACY_MIGRATION_PAGE,
        order: "desc",
        subagent: false,
        cursor,
      })
      const hidden = selectLegacyHiddenReports(legacyState.current, page.data)
      const settled: PromiseSettledResult<LegacyViewReport>[] = []
      for (let index = 0; index < hidden.length; index += LEGACY_MIGRATION_CONCURRENCY) {
        if (signal.aborted || settled.some((result) => result.status === "rejected")) break
        settled.push(
          ...(await Promise.allSettled(
            hidden
              .slice(index, index + LEGACY_MIGRATION_CONCURRENCY)
              .map((report) => input.sdk.api.session.view(report).then(() => report)),
          )),
        )
      }
      dispatchLegacy({
        type: "sessions.reported",
        reports: settled.flatMap((result) => (result.status === "fulfilled" ? [result.value] : [])),
      })
      const failure = settled.find((result): result is PromiseRejectedResult => result.status === "rejected")
      if (failure) throw failure.reason
      if (signal.aborted || page.data.length === 0 || !page.cursor.next) return
      cursor = page.cursor.next
    }
  }
  const hydrateLegacy = () =>
    dispatchLegacy({
      type: "hydrated",
      list: legacy.list,
      started: legacy.started,
      now: discovered,
      connected: connectedRef.current,
    })

  // localStorage reads the old list at once; hydrate now so unread state is right before the first effect runs.
  if (legacyReady()) hydrateLegacy()
  useEffect(() => {
    if (legacyReady()) hydrateLegacy()
  }, [])
  useEffect(() => {
    dispatchLegacy({
      type: "connection.changed",
      connected,
    })
    if (connected)
      reports.forEach((_, root) =>
        dispatchView(root, {
          type: "connected",
        }),
      )
  }, [connected])
  const unread = (session?: Pick<SessionInfo, "id" | "time">) => selectSessionUnread(legacyState.current, session)
  const roots = (directory: string) =>
    input.data.session
      .list()
      .filter(
        (session) =>
          !session.subagent && session.time.archived === undefined && session.location.directory === directory,
      )

  // An internal child agent's completion belongs to the session that owns it. A session made with `create` records
  // the creating session as its parent for lineage only, so it keeps its own unread state and notice.
  const noticeRoot = (sessionID: string) =>
    input.data.session.get(sessionID)?.subagent ? input.data.session.root(sessionID) : sessionID
  const view = (sessionID: string) => {
    const root = noticeRoot(sessionID)
    const session = input.data.session.get(root)
    const idle = session?.time.idle
    if (idle === undefined || !isSessionUnread(session)) return
    dispatchView(root, {
      type: "view",
      idle,
    })
  }

  // Loading the session keeps a background completion visible in the server-derived unread state.
  const lookup = async (sessionID: string) => {
    const session = input.data.session.get(sessionID)
    if (session) return session
    return input.data.session
      .sync(sessionID)
      .then(() => input.data.session.get(sessionID))
      .catch(() => undefined)
  }
  const handleSessionIdle = (sessionID: string, eventID: string) => {
    // A running subagent's report wakes the session again, so it isn't done yet.
    if (hasRunningChild(input.data, sessionID)) return
    void lookup(sessionID).then((session) => {
      if (disposed.value) return
      if (!session) return
      if (session.subagent) return
      const hasOpenTab = sessionIDHasOpenTab(tabs.store, input.key, sessionID)
      if (hasOpenTab && settings.sounds.agentEnabled) {
        void input.coordinator.sound(`${input.key}\0${eventID}`, () => playSoundById(settings.sounds.agent))
      }
      if (hasOpenTab && settings.notifications.agent) {
        void input.coordinator.system(`${input.key}\0${eventID}`, () =>
          platform.notify(language.t("notification.session.responseReady.title"), session.title ?? sessionID, () =>
            openNotificationSession(tabs, input.key, sessionID),
          ),
        )
      }
    })
  }
  const handleSessionError = (sessionID: string, eventID: string) => {
    void lookup(sessionID).then((session) => {
      if (disposed.value) return
      if (session?.subagent) return
      const hasOpenTab = sessionIDHasOpenTab(tabs.store, input.key, sessionID)
      if (hasOpenTab && settings.sounds.errorsEnabled) {
        void input.coordinator.sound(`${input.key}\0${eventID}`, () => playSoundById(settings.sounds.errors))
      }
      const description = session?.title ?? language.t("notification.session.error.fallbackDescription")
      if (hasOpenTab && settings.notifications.errors) {
        void input.coordinator.system(`${input.key}\0${eventID}`, () =>
          platform.notify(language.t("notification.session.error.title"), description, () =>
            openNotificationSession(tabs, input.key, sessionID),
          ),
        )
      }
    })
  }
  const handleRequest = async (kind: keyof typeof requestTitles, sessionID: string, requestID: string) => {
    const session = await lookup(sessionID)
    if (!session || disposed.value) return
    const target = sessionIDHasOpenTab(tabs.store, input.key, sessionID) ? sessionID : noticeRoot(sessionID)
    if (!sessionIDHasOpenTab(tabs.store, input.key, target)) return
    const category = kind === "question" || kind === "mcp-elicitation" ? "questions" : "permissions"
    const pending = () => {
      if (disposed.value) return false
      if (kind !== "permission") return input.data.session.form.list(sessionID)?.some((form) => form.id === requestID)
      if (settings.permissions.autoApproves(projectSettingsKey(input.sdk.scope, session.projectID))) return false
      return input.data.session.permission.list(sessionID)?.some((request) => request.id === requestID)
    }
    if (!pending()) return
    const key = `${input.key}\0${kind}:${requestID}`
    // The two categories name their own settings fields; there is no index signature to
    // read them through.
    const soundEnabled =
      category === "questions" ? settings.sounds.questionsEnabled : settings.sounds.permissionsEnabled
    const sound = category === "questions" ? settings.sounds.questions : settings.sounds.permissions
    const notices = category === "questions" ? settings.notifications.questions : settings.notifications.permissions
    if (soundEnabled) {
      void input.coordinator.sound(key, () => {
        if (pending()) return playSoundById(sound)
      })
    }
    if (!notices) return
    void input.coordinator.system(key, () => {
      if (!pending()) return
      return platform.notify(language.t(requestTitles[kind]), session.title ?? sessionID, () =>
        openNotificationSession(tabs, input.key, target),
      )
    })
  }
  const handler = (event: Parameters<Parameters<ServerSDK["event"]["listen"]>[0]>[0]) => {
    if (event.type === "permission.asked") {
      void handleRequest("permission", event.data.sessionID, event.data.id)
      return
    }
    if (event.type === "form.created") {
      const kind = event.data.form.metadata?.kind
      if (kind === "question" || kind === "mcp-elicitation" || kind === "websearch.provider") {
        void handleRequest(kind, event.data.form.sessionID, event.data.form.id)
      }
      return
    }
    if (event.type === "session.execution.failed") {
      handleSessionError(event.data.sessionID, event.id)
      return
    }
    if (event.type === "session.execution.succeeded") handleSessionIdle(event.data.sessionID, event.id)
  }
  const latestHandler = useRef(handler)
  latestHandler.current = handler
  const unsub = useRef<VoidFunction | undefined>(undefined)
  if (!unsub.current) unsub.current = input.sdk.event.listen((event) => latestHandler.current(event))
  useEffect(() => {
    return () => {
      disposed.value = true
      unsub.current?.()
      dispatchLegacy({
        type: "disposed",
      })
      reports.forEach((_, root) =>
        dispatchView(root, {
          type: "disposed",
        }),
      )
    }
  }, [])
  return {
    session: {
      /**
       * Whether the session's root has an execution result no client has viewed yet. `snapshot` stands in for a root
       * session that isn't loaded, such as a row from the fetched home index.
       */
      unread(sessionID: string, snapshot?: SessionInfo) {
        return unread(input.data.session.get(noticeRoot(sessionID)) ?? snapshot)
      },
      /** Reports the session's latest idle transition to the server as viewed. */
      markViewed: view,
    },
    project: {
      hasUnread(directory: string) {
        return roots(directory).some((session) => unread(session))
      },
      markViewed(directory: string) {
        roots(directory).forEach((session) => view(session.id))
      },
    },
  }
}
export const useNotification = () => {
  const server = useServer()
  return server.ctx.notification
}
