import { MainSurface, Plugin, Style } from "@aicraft/aix/gui"
import { Aicraft } from "@aicraft/client"
import { Itsm } from "../src/rpc.js"
import { catalog } from "./i18n.js"
import { ItsmPage } from "./ipc.js"
import { Page } from "./page.js"
import { css } from "./styles.js"

/** 服务端还没连上时窗口看到的样子：三块都是空的，不是错误。 */
const Empty: Itsm.Snapshot = { time: 0, templates: [], profiles: [], runs: [], live: null }

/**
 * 主进程半：把服务端的 RPC 事件折叠成每个窗口都能读的一份快照。
 *
 * 引擎在插件服务端跑（`bun:sqlite` 读验证码、本机 Chrome），窗口不能直接碰它；
 * 所以窗格的方法都转给服务端，服务端的 `changed` 事件再由这里推给窗口。
 */
const main: Plugin.MainSetup = (ctx) => {
  let snapshot: Itsm.Snapshot = Empty
  let alive = true
  let wake: (() => void) | undefined
  let started = false

  const provider = ctx.provide(ItsmPage, {
    state: () => {
      ensureListening()
      return snapshot
    },
    start: (input) => connected().start(input),
    saveProfile: (input) => connected().saveProfile(input),
    refresh: async () => {
      const next = await connected().snapshot({})
      publish(next)
      return next
    },
  })

  function publish(next: Itsm.Snapshot) {
    snapshot = next
    provider.changed()
  }

  /** 页面一订阅就开播；没有页面时不必占用一条事件连接。 */
  function ensureListening() {
    if (started) return
    started = true
    void listen()
  }

  function connected() {
    const endpoint = ctx.serverEndpoints.get("sidecar")
    if (endpoint === undefined) throw new Error(ctx.t("itsm.common.offline"))
    return Aicraft.make({ baseUrl: endpoint.url, headers: endpoint.headers }).rpc(Itsm.Definition)
  }

  function rpc() {
    const endpoint = ctx.serverEndpoints.get("sidecar")
    if (endpoint === undefined) return undefined
    return Aicraft.make({ baseUrl: endpoint.url, headers: endpoint.headers }).rpc(Itsm.Definition)
  }

  async function listen() {
    while (alive) {
      const found = rpc()
      if (found === undefined) {
        await pause(1000)
        continue
      }
      try {
        publish(await found.snapshot({}))
        for await (const event of found.events.subscribe("changed")) {
          if (!alive) return
          publish(event.data)
        }
      } catch (cause) {
        // 断线时保留上一份快照；第一份都还没到，就让人看见服务没连上。
        if (snapshot.templates.length === 0 && snapshot.runs.length === 0) {
          publish({ ...Empty, time: Date.now(), error: describe(cause) })
        }
      }
      if (!alive) return
      await pause(1500)
    }
  }

  function pause(ms: number) {
    return new Promise<void>((resolve) => {
      wake = resolve
      setTimeout(resolve, ms)
    })
  }

  ctx.onCleanup(() => {
    alive = false
    wake?.()
    provider.dispose()
  })
}

/** 窗口半：一级导航页 `/plugins/changhong.itsm/itsm`。 */
const setup: Plugin.Setup = (ctx) => {
  ctx.add(Style, css)
  const page = ctx.main(ItsmPage)

  ctx.add(MainSurface, {
    id: "itsm",
    get title() {
      return ctx.t("itsm.page.title")
    },
    icon: "review",
    order: 20,
    badge: () => (page.state()?.live ? 1 : 0),
    render: () => <Page ctx={ctx} page={page} />,
  })
}

function describe(cause: unknown) {
  return cause instanceof Error ? cause.message : String(cause)
}

export default Plugin.define({ main, setup, i18n: catalog })
