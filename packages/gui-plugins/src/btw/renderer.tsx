/** @jsxImportSource react */
import { Suspense, lazy, useEffect } from "react"
import { Icon } from "@aicraft/ui/icon"
import { Command, useKeyed, type PanelTab, type Plugin } from "@aicraft/aix/gui"
import { BuiltinPanel, onIdle } from "@aicraft/aix/gui/builtin"
import { createBtw } from "./model"
import type Btw from "./index"
const setup: Plugin.Setup<typeof Btw> = (ctx) => {
  const SessionBtwPanel = lazy(() => import("./panel"))
  useEffect(() => {
    return onIdle(() => void import("./panel"))
  }, [])
  const layout = ctx.layout
  const sessions = ctx.sessions
  const btw = createBtw(ctx)
  // setup 只运行一次（宿主用 ref 守住首渲染），因此这里必须是访问器：Solid 里 `mounted` 是 `createMemo`，
  // 读取才求值；写成常量会把"首个会话是否已挂载"固化，之后 `/btw` 就按那一次的答案永久开或永久关。
  const mounted = () => !!sessions.current()

  // Tab objects per session, reused so strip updates and session switches do not rebuild a trigger.
  const tabs = new Map<string, Map<string, PanelTab>>()

  // Drops the tab objects of sessions whose shell tab closed.
  useKeyed(
    () => [...sessions.list().map((session) => session.key), sessions.current()?.key].join("\u0000"),
    () => {
      const keep = new Set([...sessions.list().map((session) => session.key), sessions.current()?.key])
      tabs.forEach((_cache, key) => {
        if (!keep.has(key)) tabs.delete(key)
      })
    },
  )
  ctx.add(
    Command,
    (): Command => ({
      id: "ask",
      title: ctx.t("command.title"),
      description: ctx.t("command.description"),
      group: ctx.t("command.category.session"),
      section: "session",
      slash: {
        name: "btw",
        arguments: true,
      },
      hidden: true,
      // Offered only while a session is open in a desktop-width window.
      enabled: !layout.narrow() && mounted(),
      run: (input) => btw.ask(input),
    }),
  )
  ctx.add(BuiltinPanel, {
    id: "main",
    region: "side",
    transient: true,
    // Layouts saved before plugins store the tab as "btw"; as a panel key it leaves like any unlisted transient tab.
    legacy: {
      btw: "main",
    },
    // One tab per stored question. Until the session's store loads, its tabs stay listed but hidden so restore keeps
    // them; afterwards a tab without a stored question leaves the strip.
    list: (input) => {
      if (input.open.length === 0) return []
      const saved = btw.saved(input.session)
      const cache = tabs.get(input.session.key) ?? new Map<string, PanelTab>()
      tabs.set(input.session.key, cache)
      return input.open.flatMap((id) => {
        if (saved.ready() && !saved.value?.chats.some((item) => item.id === id)) return []
        const existing = cache.get(id)
        if (existing) return [existing]
        const tab: PanelTab = {
          id,
          get title() {
            return saved.value?.chats.find((item) => item.id === id)?.question ?? ctx.t("tab.title")
          },
          get hidden() {
            return !saved.ready()
          },
          label: (state) => (
            <div className="flex min-w-0 items-center gap-1.5">
              <Icon name="comment" className="shrink-0" />
              <span className="truncate">{btw.question(state.session, id) ?? ctx.t("tab.title")}</span>
            </div>
          ),
        }
        cache.set(id, tab)
        return [tab]
      })
    },
    render: (props) => (
      <Suspense>
        <SessionBtwPanel btw={btw} session={props.session} id={props.tab.id} />
      </Suspense>
    ),
    close: (input) => {
      btw.remove(input.session, input.tab.id)
      tabs.get(input.session.key)?.delete(input.tab.id)
    },
  })
}
export default setup
