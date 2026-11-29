/** @jsxImportSource react */
import { Suspense, lazy, useEffect } from "react"
import { Slot, usePanel, type Plugin } from "@aicraft/aix/gui"
import { BuiltinPanel, onIdle, type BuiltinPanelTab } from "@aicraft/aix/gui/builtin"
import { SessionContextUsage } from "./indicator"
import type definition from "./index"
const setup: Plugin.Setup<typeof definition> = (ctx) => {
  const SessionContextTab = lazy(() => import("./tab"))
  // Compile the tab while the app idles, so the first open renders at once.
  useEffect(() => {
    return onIdle(() => void SessionContextTab.preload())
  }, [])

  // One tab object for every session, so neither strip updates nor a session switch remount its trigger; the label
  // reads the routed session from its state.
  const tab: BuiltinPanelTab = {
    id: "main",
    get title() {
      return ctx.t("tab.title")
    },
    draggable: false,
    first: true,
    fallback: true,
    label: (state) => (
      <div className="flex items-center gap-2">
        <SessionContextUsage session={state.session} variant="indicator" />
        <div>{ctx.t("tab.title")}</div>
      </div>
    ),
  }
  ctx.add(Slot, {
    at: "session.header",
    order: 10,
    render: (input) => (
      <SessionContextUsage session={input.session} active={input.active} placement="bottom" compact={input.compact} />
    ),
  })
  ctx.add(
    BuiltinPanel,
    (): BuiltinPanel => ({
      id: "main",
      region: "side",
      // The two-column stats, the system prompt and the raw message rows need this much room to read in full; the
      // conversation keeps at least its minimum beside it.
      width: 600,
      // Stored before plugins as "context".
      legacy: {
        context: "main",
      },
      mobile: {
        title: ctx.t("mobile.title"),
        order: 40,
        kind: "menu",
        icon: "status",
      },
      list: (input) => (input.open.includes("main") ? [tab] : []),
      closed: () => ({
        icon: "status",
      }),
      render: (props) => {
        const panel = usePanel()
        return panel.placement() !== "mobile" ? (
          <div className="relative pt-2 flex-1 min-h-0 overflow-hidden">
            <Suspense>
              <SessionContextTab session={props.session} />
            </Suspense>
          </div>
        ) : (
          <Suspense>
            <SessionContextTab session={props.session} />
          </Suspense>
        )
      },
    }),
  )
}
export default setup
