/** @jsxImportSource react */
import { createSimpleContext } from "@aicraft/ui/context"
import { useLocation, useNavigate } from "react-router"
import { useEffect, useRef, useState } from "react"
import type { SessionInfo } from "@aicraft/client/promise"
import { usePlatform } from "@/runtime/platform/platform"
import type { ServerCtx } from "@/runtime/server/runtime"
import type { ServerConnection } from "@/runtime/server/registry"
import { sessionHref } from "@/shell/routes/session"
import { findSessionTab, useTabs } from "@/shell/tabs/tabs"
import type { createVoiceCall } from "./call"
import {
  createVoiceCallState,
  isConnecting,
  transitionVoiceCall,
  voiceCallView,
  type VoiceCallEffect,
  type VoiceCallEvent,
} from "./call-machine"
export const { provider: VoiceProvider, use: useVoice } = createSimpleContext({
  name: "Voice",
  init: () => {
    const platform = usePlatform()
    const navigate = useNavigate()
    const location = useLocation()
    const tabs = useTabs()
    const [call, setCall] = useState(createVoiceCallState<ServerCtx>)

    // Two dispatches in one tick must see each other, so the machine's state is read from a
    // ref that every dispatch updates synchronously; `call` drives the render.
    const current = useRef(call)
    const view = voiceCallView(call)

    // The call's transports and tools, loaded on its first connect and kept across Rejoin.
    const session = useRef<ReturnType<typeof createVoiceCall> | undefined>(undefined)
    // The latest transport close; the next join waits for it so the active-call IPC is released in order.
    const closing = useRef<Promise<unknown>>(Promise.resolve())

    // Resolves once the router shows href; voice must not report a move that didn't happen.
    const routed = (href: string, signal: AbortSignal) =>
      new Promise<void>((resolve, reject) => {
        const started = Date.now()
        const check = () => {
          if (signal.aborted) return reject(signal.reason)
          if (location.pathname === href) return resolve()
          if (Date.now() - started > 3000) return reject(new Error("Desktop did not show the session"))
          setTimeout(check, 50)
        }
        check()
      })
    const dispatch = (event: VoiceCallEvent<ServerCtx>) => {
      const before = current.current
      const next = transitionVoiceCall(before, event)
      if (next.state !== before) {
        current.current = next.state
        setCall(next.state)
      }
      next.effects.forEach(perform)
    }
    const perform = (effect: VoiceCallEffect<ServerCtx>) => {
      if (effect.type === "connect") return connect(effect)
      if (effect.type === "teardown") return teardown(effect)
      if (effect.type === "disconnect") {
        closing.current = Promise.all([closing.current, session.current?.disconnect(effect.attempt)])
        return
      }
      if (effect.type === "activate") return session.current?.activate(effect.attempt, effect.sync)
      if (effect.type === "instructions") return session.current?.instructions(effect.attempt, effect.viewing)
      session.current?.mute(effect.attempt, effect.muted)
    }
    const connect = (
      effect: Extract<
        VoiceCallEffect<ServerCtx>,
        {
          type: "connect"
        }
      >,
    ) => {
      const timer = setTimeout(
        () =>
          dispatch({
            type: "connect.timeout",
            attempt: effect.attempt,
          }),
        effect.timeout,
      )
      void closing.current
        .then(() => import("./call"))
        .then(({ createVoiceCall }) => {
          // A call that ended while the module loaded must not leave a session listening behind it.
          if (!isConnecting(current.current, effect.attempt)) return
          session.current ??= createVoiceCall({
            ctx: effect.ctx,
            platform,
            open: async (next, signal) => {
              const href = sessionHref(effect.server, next.id)

              // Subagent sessions open inside their root session's tab, which the titlebar finds from the route.
              const tab =
                findSessionTab(tabs.store, effect.server, next.id) ??
                (next.subagent
                  ? undefined
                  : tabs.addSessionTab({
                      server: effect.server,
                      sessionId: next.id,
                    }))
              if (tab) tabs.remember(tab)
              navigate(href)
              await routed(href, signal)
              // A call that ended or dropped mid-open must not take over the view.
              signal.throwIfAborted()
              dispatch({
                type: "session.viewed",
                server: effect.server,
                session: {
                  id: next.id,
                  title: next.title,
                },
              })
            },
            tabs: () =>
              tabs.store.flatMap((tab) =>
                tab.type === "session" && tab.server === effect.server ? [tab.sessionId] : [],
              ),
            call: () => current.current,
            dispatch,
          })
          const active = session.current
          return active.connect(effect.attempt, effect.viewing, effect.muted)
        })
        .catch(() =>
          dispatch({
            type: "connect.failed",
            attempt: effect.attempt,
            failure: "connection",
          }),
        )
        .finally(() => clearTimeout(timer))
    }
    const teardown = (
      effect: Extract<
        VoiceCallEffect<ServerCtx>,
        {
          type: "teardown"
        }
      >,
    ) => {
      const done = Promise.all([closing.current, session.current?.dispose()])
      const timer = setTimeout(
        () =>
          dispatch({
            type: "end.timeout",
            attempt: effect.attempt,
          }),
        effect.timeout,
      )
      session.current = undefined
      closing.current = done
      void done.then(() => {
        clearTimeout(timer)
        dispatch({
          type: "end.settled",
          attempt: effect.attempt,
        })
      })
    }
    const end = () =>
      dispatch({
        type: "end",
      })

    // The page is going away: end the call before the window tears its transports down. Both
    // listeners follow the component, so a remount does not stack a second pair.
    useEffect(() => {
      const leave = () =>
        dispatch({
          type: "end",
        })
      window.addEventListener("pagehide", leave)
      window.addEventListener("beforeunload", leave)
      return () => {
        window.removeEventListener("pagehide", leave)
        window.removeEventListener("beforeunload", leave)
        dispatch({
          type: "disposed",
        })
      }
    }, [])
    return {
      view,
      end,
      mute: () =>
        dispatch({
          type: "mute.toggled",
        }),
      rejoin: () =>
        dispatch({
          type: "rejoin",
        }),
      /** Tells the call which session is on screen; ignored unless a call on that server is open. */
      syncSession(server: ServerConnection.Key, session: SessionInfo) {
        dispatch({
          type: "session.viewed",
          server,
          session: {
            id: session.id,
            title: session.title,
          },
        })
      },
      start(server: ServerConnection.Key, ctx: ServerCtx, session: SessionInfo) {
        dispatch({
          type: "start",
          server,
          ctx,
          session: {
            id: session.id,
            title: session.title,
          },
        })
      },
    }
  },
})
