import { useQuery } from "@tanstack/react-query"
import type { PluginInfo } from "@aicraft/client"
import { Button } from "@aicraft/ui/button"
import { Dialog, DialogBody, DialogHeader, DialogTitleGroup } from "@aicraft/ui/dialog"
import { ErrorDetails } from "@aicraft/ui/error-details"
import { Icon } from "@aicraft/ui/icon"
import { Loader } from "@aicraft/ui/loader"
import { MenuScroll } from "@aicraft/ui/menu-scroll"
import { Switch } from "@aicraft/ui/switch"
import { TextInput } from "@aicraft/ui/text-input"
import { showToast } from "@aicraft/ui/toast"
import { Tooltip } from "@aicraft/ui/tooltip"
import { TruncatedText } from "@aicraft/ui/truncated-text"
import { useMutation } from "@tanstack/react-query"
import { JSX, PointerEvent, useEffect, useId, useMemo, useState } from "react"
import { produce } from "immer"
import { Component } from "@aicraft/ui/react"
import { useKeyed, useDrawer, usePlugin, type MountedSession } from "@aicraft/aix/gui"
import { globalConfigDirectory, serviceConfigFile } from "./config-file"
import { builtinContext } from "@aicraft/aix/gui/builtin"
import { createFlyoutMotion } from "./flyout-motion"
/** @jsxImportSource react */
const services = [
  {
    type: "mcp",
    icon: "mcp",
    label: "mcp",
  },
  {
    type: "plugins",
    icon: "cube",
    label: "plugins",
  },
  {
    type: "skills",
    icon: "graduation-cap",
    label: "skills",
  },
] as const
type Service = (typeof services)[number]["type"]
type ServiceProps = {
  session: MountedSession
  directory: string
  shown: boolean
  /** Closes the details popover, once an action opened something beside it. */
  onClose?: () => void
}

/** One service's list: its load state, what its row summarises, and the list itself. */
type ServiceSource = {
  readonly loading: boolean
  readonly ready: boolean
  readonly error: boolean
  readonly count: number
  readonly failed: boolean
  retry: () => void
  Body: Component
  /** The actions under the list, outside its scroll box so they stay in view. */
  Footer: Component
}

// How long a pointer may rest inside the safe triangle before the row under it takes over.
const AIM_TIMEOUT = 100
export function SessionServerPanel(
  props: ServiceProps & {
    mobile?: boolean
  },
) {
  const ctx = usePlugin()
  const name = () => (ctx.servers.list().length < 2 ? ctx.t("server") : props.session.server.name)
  return props.directory ? (
    <ServiceMenu
      session={props.session}
      directory={props.directory}
      shown={props.shown}
      mobile={props.mobile}
      name={name()}
      onClose={props.onClose}
    />
  ) : (
    <section className="session-summary-card" data-section="server">
      <ServerHeading name={name()} />
    </section>
  )
}
function ServerHeading(props: { name: string }) {
  return (
    <h2 className="session-summary-row session-summary-heading">
      <span dir="auto" className="session-summary-label">
        {props.name}
      </span>
    </h2>
  )
}
function ServiceMenu(
  props: ServiceProps & {
    mobile?: boolean
    name: string
  },
) {
  const ctx = usePlugin()
  const drawer = useDrawer()
  const id = useId()
  const motion = createFlyoutMotion()

  // A new scope whenever visibility changes closes the flyout.
  const scope = useMemo(() => ({}), [props.shown])

  // A signal, not a store field: a store would wrap the scope object and never match it.
  const [open, setOpen] = useState<{
    readonly scope: object
    readonly service: Service
  }>()
  const [menu, setMenu] = useState<{
    // The pane on show, kept through the flyout's exit so it fades out with its list.
    pane: Service | undefined
    // Where the trigger row sits in the flyout's containing block, and the room around it in the viewport.
    anchor: {
      row: number
      above: number
      below: number
    }
    heights: Partial<Record<Service, number>>
    overflow: Partial<Record<Service, boolean>>
  }>(() => ({
    pane: undefined,
    anchor: {
      row: 0,
      above: 0,
      below: 0,
    },
    heights: {},
    overflow: {},
  }))
  const sources: Record<Service, ServiceSource> = {
    mcp: useMcp(props, () => close()),
    plugins: useCatalog(props, "plugins"),
    skills: useCatalog(props, "skills"),
  }
  const active = () => {
    const current = open
    return current?.scope === scope ? current.service : undefined
  }
  const height = () => (menu.pane ? (menu.heights[menu.pane] ?? 0) : 0) + 4
  // Beside its row, kept inside the viewport.
  const offset = () => Math.max(-menu.anchor.above, Math.min(menu.anchor.row - 2, menu.anchor.below - height()))
  const rows: Partial<Record<Service, HTMLButtonElement>> = {}
  const panes: Partial<Record<Service, HTMLElement>> = {}
  const scrollers: Partial<Record<Service, HTMLElement>> = {}
  const [flyout, setFlyout] = useState<HTMLDivElement | null>(null)
  const [surface, setSurface] = useState<HTMLDivElement | null>(null)
  // The flyout's containing block in the viewport, measured when a list opens and on scroll or resize, so pointer
  // moves never read layout.
  const bounds = {
    left: 0,
    right: 0,
    top: 0,
  }
  // Each list refreshes the first time it shows after the flyout opens.
  const refreshed = new Set<Service>()
  // The two latest pointer positions at least 2px apart, which give the pointer's heading.
  const trail = {
    x: 0,
    y: 0,
    px: 0,
    py: 0,
  }
  let pending: ReturnType<typeof setTimeout> | undefined
  useEffect(() => {
    return () => clearTimeout(pending)
  }, [])

  // Places the flyout beside a row: where the row sits in the containing block, and the room around it.
  const measure = (service: Service) => {
    const row = rows[service]
    const box = flyout?.offsetParent
    if (!row || !box) return false
    const base = box.getBoundingClientRect()
    bounds.left = base.left
    bounds.right = base.right
    bounds.top = base.top
    setMenu((menu) =>
      produce(menu, (draft) => {
        draft.anchor = {
          row: row.getBoundingClientRect().top - base.top,
          above: base.top - 16,
          below: window.innerHeight - 16 - base.top,
        }
      }),
    )
    return true
  }
  const activate = (service: Service, focus = false) => {
    clearTimeout(pending)
    if (!flyout || !surface) return
    const opening = active() === undefined
    if (!refreshed.has(service)) {
      refreshed.add(service)
      if (!sources[service].loading) sources[service].retry()
    }

    // The first open lands beside its row at its list's height; later switches glide and resize.
    if (opening) {
      flyout.style.transition = "none"
      surface.style.transition = "none"
    }
    if (!measure(service)) return
    setOpen({
      scope: scope,
      service,
    })
    setMenu((menu) =>
      produce(menu, (draft) => {
        draft.pane = service
      }),
    )
    if (opening) {
      void flyout.offsetHeight
      flyout.style.removeProperty("transition")
      surface.style.removeProperty("transition")
    }
    if (focus) {
      const pane = panes[service]
      if (pane) (focusables(pane)[0] ?? pane).focus()
    }
  }
  const close = (focus = false) => {
    clearTimeout(pending)
    const service = active()

    // Focus returns to the row before the list goes inert, so it never falls to the document.
    if (focus && service) rows[service]?.focus()
    refreshed.clear()
    setOpen(undefined)
  }

  // Moving between rows switches at once, except while the pointer heads for the open flyout across other rows.
  const hover = (event: PointerEvent<HTMLDivElement>) => {
    if (event.pointerType === "touch") return
    if (Math.hypot(event.clientX - trail.x, event.clientY - trail.y) >= 2) {
      trail.px = trail.x
      trail.py = trail.y
      trail.x = event.clientX
      trail.y = event.clientY
    }

    // A closed flyout opens when the pointer enters a row, so a pointer resting where Escape closed it stays put.
    if (!active()) return
    const target = event.target
    const service =
      target instanceof Node ? services.find((item) => rows[item.type]?.contains(target))?.type : undefined
    if (!service || service === active()) return clearTimeout(pending)
    if (!aiming(event)) return activate(service)
    clearTimeout(pending)
    pending = setTimeout(() => activate(service), AIM_TIMEOUT)
  }

  // Whether the pointer's last step points into the open flyout: inside the triangle from its previous position to
  // the flyout's near edge.
  const aiming = (event: PointerEvent) => {
    if (!active()) return false
    // The flyout sits against the containing block's inline start, where it is heading rather than where it is.
    const edge = ctx.locale.direction() === "rtl" ? bounds.right : bounds.left
    const top = bounds.top + offset()
    return insideTriangle(
      {
        x: event.clientX,
        y: event.clientY,
      },
      {
        x: trail.px,
        y: trail.py,
      },
      {
        x: edge,
        y: top - 8,
      },
      {
        x: edge,
        y: top + height() + 8,
      },
    )
  }
  const keydown = (event: { key: string; target: EventTarget | null; preventDefault(): void }) => {
    const target = event.target
    if (!(target instanceof HTMLElement)) return
    const rtl = ctx.locale.direction() === "rtl"
    const into = rtl ? "ArrowLeft" : "ArrowRight"
    const back = rtl ? "ArrowRight" : "ArrowLeft"
    const row = services.findIndex((item) => rows[item.type] === target)
    if (row !== -1) {
      if (event.key === into) {
        event.preventDefault()
        activate(services[row].type, true)
      }
      if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return
      event.preventDefault()
      const next = services[(row + (event.key === "ArrowDown" ? 1 : services.length - 1)) % services.length].type
      rows[next]?.focus()
      if (active()) activate(next)
      return
    }
    const pane = menu.pane ? panes[menu.pane] : undefined
    if (!pane?.contains(target)) return
    if (event.key === back) {
      event.preventDefault()
      close(true)
      return
    }
    if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return
    event.preventDefault()
    const items = focusables(pane)
    const index = items.findIndex((item) => item === target || item.contains(target))
    const step = event.key === "ArrowDown" ? 1 : -1
    items[index === -1 ? 0 : (index + step + items.length) % items.length]?.focus()
  }

  // While a list is open: Escape closes only the flyout, before the details popover's own Escape handling sees it,
  // and scrolling or resizing measures the flyout's place again.
  const flyoutOpen = active() !== undefined
  useEffect(() => {
    if (!flyoutOpen) return
    const remeasure = () => {
      const service = active()
      if (service) measure(service)
    }
    const escape = (event: Event) => {
      if (!(event instanceof KeyboardEvent)) return
      const focused = document.activeElement
      if (event.key !== "Escape" || !focused || !(flyout?.parentElement?.contains(focused) ?? false)) return
      event.preventDefault()
      event.stopPropagation()
      close(!!flyout?.contains(focused))
    }
    document.addEventListener("keydown", escape, true)
    document.addEventListener("scroll", remeasure, {
      capture: true,
      passive: true,
    })
    window.addEventListener("resize", remeasure)
    return () => {
      document.removeEventListener("keydown", escape, true)
      document.removeEventListener("scroll", remeasure, true)
      window.removeEventListener("resize", remeasure)
    }
  }, [flyoutOpen, flyout])

  // Measures each list, so the flyout clips to the one on show and knows when it scrolls.
  const observer = new ResizeObserver((entries) =>
    entries.forEach((entry) => {
      const service = services.find((item) => panes[item.type]?.contains(entry.target))?.type
      const pane = service ? panes[service] : undefined
      const scroller = service ? scrollers[service] : undefined
      if (!service || !pane || !scroller) return
      setMenu((menu) =>
        produce(menu, (draft) => {
          draft.heights[service] = pane.offsetHeight
          draft.overflow[service] = scroller.scrollHeight > scroller.clientHeight + 1
        }),
      )
    }),
  )
  useEffect(() => {
    return () => observer.disconnect()
  }, [])
  if (props.mobile && drawer) {
    return (
      <section className="session-summary-card" data-section="server">
        <ServerHeading name={props.name} />
        <div className="session-summary-rows">
          {services.map((service) => {
            const source = sources[service.type]
            // In a narrow-screen drawer the service list replaces the drawer's view.

            const content = (
              <div className="session-summary-card session-service-drawer" aria-busy={source.loading}>
                <ServiceBody source={source}>
                  <source.Body />
                </ServiceBody>
                <ServiceFooter source={source} />
              </div>
            )
            return (
              <button
                type="button"
                className="session-summary-row"
                onClick={(event) => {
                  if (!source.loading) source.retry()
                  drawer.open({
                    title: ctx.t(service.label),
                    content,
                    trigger: event.currentTarget,
                  })
                }}
              >
                <Icon name={service.icon} className="shrink-0 text-v2-icon-icon-muted" />
                <span className="session-summary-label">{ctx.t(service.label)}</span>
                <Icon
                  name="chevron-right"
                  className="session-summary-menu-indicator shrink-0 text-v2-icon-icon-muted"
                />
              </button>
            )
          })}
        </div>
      </section>
    )
  }
  return (
    <>
      <section className="session-summary-card" data-section="server" onKeyDown={keydown}>
        <ServerHeading name={props.name} />
        <div className="session-summary-rows" onPointerMove={hover} onPointerLeave={() => clearTimeout(pending)}>
          {services.map((service) => {
            const source = sources[service.type]
            return (
              <button
                ref={(element) => {
                  if (element) rows[service.type] = element
                }}
                type="button"
                className="session-summary-row session-service-trigger"
                data-expanded={active() === service.type || undefined}
                aria-expanded={active() === service.type}
                aria-controls={`${id}-${service.type}`}
                onPointerEnter={(event) => {
                  if (event.pointerType !== "touch" && active() === undefined) activate(service.type)
                }}
                onClick={(event) => activate(service.type, event.detail === 0)}
              >
                <Icon name={service.icon} className="shrink-0 text-v2-icon-icon-muted" />
                <span className="session-summary-label">{ctx.t(service.label)}</span>
                {source.ready && !source.error && (
                  <>
                    {source.failed && <span className="session-service-dot" data-status="failed" aria-hidden="true" />}
                    {source.count && (
                      <span className="session-service-count" aria-hidden="true">
                        {source.count}
                      </span>
                    )}
                  </>
                )}
                <Icon
                  name="chevron-right"
                  className="session-summary-menu-indicator session-service-chevron shrink-0 text-v2-icon-icon-muted"
                />
              </button>
            )
          })}
        </div>
      </section>
      <div
        ref={setFlyout}
        className="session-service-flyout"
        data-open={active() !== undefined || undefined}
        data-motion={motion || undefined}
        inert={active() === undefined}
        style={{
          transform: `translateY(${offset()}px)`,
        }}
        onKeyDown={keydown}
        onPointerEnter={() => clearTimeout(pending)}
      >
        <div className="session-service-flyout-body">
          <div
            ref={setSurface}
            className="session-service-flyout-surface"
            style={{
              ["--flyout-height" as string]: `${height()}px`,
            }}
          >
            {services.map((service) => {
              const source = sources[service.type]
              return (
                <div
                  ref={(element) => {
                    if (!element) return
                    panes[service.type] = element
                    observer.observe(element)
                  }}
                  id={`${id}-${service.type}`}
                  className="session-service-pane"
                  role="group"
                  tabIndex={-1}
                  aria-label={ctx.t(service.label)}
                  aria-busy={source.loading}
                  data-service={service.type}
                  data-active={menu.pane === service.type || undefined}
                  data-overflow={menu.overflow[service.type] || undefined}
                  inert={menu.pane !== service.type || undefined}
                >
                  <MenuScroll
                    className="min-h-0"
                    viewportClass="session-service-scroll"
                    viewportRef={(element) => {
                      if (element) scrollers[service.type] = element
                    }}
                  >
                    <div
                      ref={(element) => {
                        if (element) observer.observe(element)
                      }}
                      className="session-service-pane-content"
                    >
                      <ServiceBody source={source}>
                        <source.Body />
                      </ServiceBody>
                    </div>
                  </MenuScroll>
                  <ServiceFooter source={source} />
                </div>
              )
            })}
          </div>
        </div>
      </div>
    </>
  )
}
function useMcp(props: ServiceProps, close: () => void): ServiceSource {
  const ctx = usePlugin()
  const data = () => props.session.server.data
  const toggle = useMcpToggle(props.session, () => props.directory)
  const load = useQuery({
    queryKey: ["mcp", props.session.server.id, props.directory, props.shown],
    enabled: props.shown && !!data(),
    queryFn: async (): Promise<void> => {
      const current = data()
      if (!current) return
      const directory = props.directory
      current.location.mcp.server.invalidate({
        directory,
      })
      await current.location.mcp.server.sync({
        directory,
      })
    },
  })
  const refetch = () => void load.refetch()
  // MCP 服务器列表由 location 同步异步填好；冻结首渲染会让这份列表永远空着。
  const servers = (
    data().location.mcp.server.list({
      directory: props.directory,
    }) ?? []
  ).toSorted((a, b) => a.name.localeCompare(b.name))
  const showError = (name: string) =>
    ctx.dialogs.open((dialog) => (
      <McpErrorDialog session={props.session} directory={props.directory} name={name} onClose={dialog.close} />
    ))
  return {
    get loading() {
      return load.isFetching
    },
    get ready() {
      return (
        data().location.mcp.server.list({
          directory: props.directory,
        }) !== undefined
      )
    },
    get error() {
      return !!load.error
    },
    get count() {
      return servers.length
    },
    get failed() {
      return servers.some((item) => item.status.status === "failed")
    },
    retry: () => void refetch(),
    Body: () =>
      servers.length ? (
        servers.map((current) => {
          const enabled = () => current.status.status !== "disabled"
          const pending = () => toggle.isPending || current.status.status === "pending"
          const failure = () => {
            const status = current.status
            return status.status === "failed" ? status.error : undefined
          }
          const signIn = () => current.status.status === "needs_auth" && !!current.integrationID
          const busy = () => toggle.isPending && toggle.variables?.name === current.name

          // The dot shows the status; the words stay for assistive technology.
          const label = () => {
            const status = current.status.status
            if (status === "pending") return ctx.t("connecting")
            if (status === "needs_auth") return ctx.t("needsAuth")
            if (status === "failed") return ctx.t("failed")
            return ctx.t(status === "connected" ? "mcp.connected" : "mcp.disabled")
          }
          const change = (value: boolean) => {
            if (pending()) return
            toggle.mutate({
              name: current.name,
              enabled: value,
            })
          }
          const follow = () => {
            if (failure()) return showError(current.name)
            change(current.status.status === "needs_auth" || !enabled())
          }
          return (
            <div
              className="session-mcp-row"
              data-status={current.status.status}
              data-disabled={pending() || undefined}
              onClick={follow}
            >
              <span className="session-mcp-name">
                <StatusDot
                  status={current.status.status}
                  error={failure()}
                  label={ctx.t("mcp.error.actionLabel", {
                    name: current.name,
                  })}
                  onClick={() => showError(current.name)}
                />
                <TruncatedText text={current.name} className="session-summary-label" />
              </span>
              <span className="session-mcp-trailing" onClick={(event) => event.stopPropagation()}>
                {signIn() ? (
                  <Button
                    size="small"
                    variant="ghost-muted"
                    className="session-mcp-sign-in"
                    disabled={pending()}
                    aria-busy={busy()}
                    aria-label={ctx.t("mcp.signIn.open", {
                      name: current.name,
                    })}
                    onClick={follow}
                  >
                    {ctx.t(busy() ? "mcp.signingIn" : "mcp.signIn")}
                  </Button>
                ) : (
                  <Switch
                    checked={enabled()}
                    disabled={pending()}
                    aria-busy={busy()}
                    description={label()}
                    className="[&_[data-slot=switch-description]]:sr-only"
                    onCheckedChange={change}
                  >
                    <span className="sr-only">{current.name}</span>
                  </Switch>
                )}
              </span>
            </div>
          )
        })
      ) : (
        <ServiceEmpty title={ctx.t("mcp.empty")} />
      ),
    Footer: () =>
      servers.length ? (
        <div className="session-service-footer">
          <span className="session-service-config-separator" role="separator" />
          <ServiceConfigLink owner={props} service="mcp" />
          <button
            type="button"
            className="session-service-config"
            onClick={() => {
              close()
              builtinContext(ctx).layout.command("mcp.toggle")
            }}
          >
            <Icon name="mcp" className="shrink-0 text-v2-icon-icon-muted" />
            <span className="min-w-0 truncate">{ctx.t("mcp.manage")}</span>
          </button>
        </div>
      ) : (
        <ServiceEmptyFooter owner={props} service="mcp" />
      ),
  }
}
function useCatalog(props: ServiceProps, service: "plugins" | "skills"): ServiceSource {
  const ctx = usePlugin()
  const data = () => props.session.server.data
  const itemsQuery = useQuery({
    queryKey: ["catalog", service, props.session.server.id, props.directory, props.shown],
    enabled: props.shown && !!data(),
    queryFn: async () => {
      const current = data()
      if (!current) return []
      const directory = props.directory
      if (service === "plugins") {
        const result = await props.session.server.client.plugin.list({
          location: {
            directory,
          },
        })
        return result.data
          .filter((plugin) => plugin.source.type !== "builtin")
          .map((plugin) => ({
            name: pluginLabel(plugin),
            status: plugin.state.status,
            error: plugin.state.status === "failed" ? plugin.state.error : undefined,
            path: undefined,
          }))
      }
      current.location.skill.invalidate({
        directory,
      })
      await current.location.skill.sync({
        directory,
      })
      return undefined
    },
  })
  const refetch = () => void itemsQuery.refetch()
  const loaded = () => itemsQuery.data !== undefined
  // 插件查询结果与技能同步都在挂载之后到达；冻结首渲染会让这份列表永远空着。
  const list = (() => {
    const entries =
      service === "plugins"
        ? loaded()
          ? (itemsQuery.data ?? [])
          : []
        : (
            data().location.skill.list({
              directory: props.directory,
            }) ?? []
          ).map((skill) => ({
            name: skill.name,
            status: undefined,
            error: undefined,
            path: skill.path,
          }))
    return entries.toSorted((a, b) => a.name.localeCompare(b.name))
  })()
  useKeyed(data, (current) =>
    useEffect(() => {
      return current.on(service === "plugins" ? "plugin.updated" : "skill.updated", (event) => {
        if (event.location?.directory !== props.directory) return
        void refetch()
      })
    }, []),
  )
  return {
    get loading() {
      return itemsQuery.isFetching
    },
    get ready() {
      return service === "plugins"
        ? loaded()
        : data().location.skill.list({
            directory: props.directory,
          }) !== undefined
    },
    get error() {
      return !!itemsQuery.error
    },
    get count() {
      return list.length
    },
    get failed() {
      return list.some((item) => item.status === "failed")
    },
    retry: () => void refetch(),
    Body: () =>
      list.length ? (
        list.map((item) =>
          item.path ? (
            // A skill opens its SKILL.md in a side tab.
            <button
              type="button"
              className="session-service-row session-service-file"
              onClick={() => {
                if (
                  ctx.links.open({
                    href: item.path,
                    session: props.session,
                  })
                )
                  props.onClose?.()
              }}
            >
              <Icon name="file-document" className="shrink-0 text-v2-icon-icon-muted" />
              <TruncatedText text={item.name} className="session-summary-label" />
            </button>
          ) : (
            <div className="session-service-row" data-status={item.status}>
              {item.status && (
                <>
                  <StatusDot status={item.status} error={item.error} />
                  {item.status === "failed" && <span className="sr-only">{ctx.t("failed")}</span>}
                </>
              )}
              <TruncatedText text={item.name} className="session-summary-label" />
            </div>
          ),
        )
      ) : (
        <ServiceEmpty title={ctx.t(service === "plugins" ? "plugins.empty" : "skills.empty")} />
      ),
    Footer: () =>
      list.length ? (
        <div className="session-service-footer">
          <span className="session-service-config-separator" role="separator" />
          {service === "skills" && <ServiceSetup owner={props} service={service} />}
          <ServiceConfigLink owner={props} service={service} />
        </div>
      ) : (
        <ServiceEmptyFooter owner={props} service={service} />
      ),
  }
}

// A status dot. A failed one shows its error on hover and, given an action, opens the full error.
function StatusDot(props: { status: string; error?: string; label?: string; onClick?: () => void }) {
  return props.error ? (
    <Tooltip
      value={<span className="session-service-error">{props.error}</span>}
      placement="top"
      className="session-service-dot-tip"
    >
      {props.onClick ? (
        <button
          type="button"
          className="session-service-dot"
          data-status={props.status}
          aria-label={props.label}
          onClick={(event) => {
            event.stopPropagation()
            props.onClick?.()
          }}
        />
      ) : (
        <span className="session-service-dot" data-status={props.status} aria-hidden="true" />
      )}
    </Tooltip>
  ) : (
    <span className="session-service-dot" data-status={props.status} aria-hidden="true" />
  )
}
function ServiceBody(props: { source: ServiceSource; children: JSX.Element }) {
  const ctx = usePlugin()
  return props.source.ready || !props.source.loading ? (
    !props.source.error ? (
      props.children
    ) : (
      <div className="session-service-message" role="alert">
        <p>{ctx.t("common.requestFailed")}</p>
        <button type="button" className="session-summary-row" onClick={() => props.source.retry()}>
          {ctx.t("retry")}
        </button>
      </div>
    )
  ) : (
    <div className="session-service-message" role="status">
      {ctx.t("common.loading")}
    </div>
  )
}

// Shown once the list is, as ServiceBody shows it.
function ServiceFooter(props: { source: ServiceSource }) {
  return (props.source.ready || !props.source.loading) && !props.source.error && <props.source.Footer />
}
function ServiceConfigLink(props: { owner: ServiceProps; service: Service }) {
  const ctx = usePlugin()
  const system = ctx.system
  const local = () => props.owner.session.server.local
  const [store, setStore] = useState(() => ({
    opening: false,
    copied: false,
  }))
  const label = () => ctx.t(local() ? "configure" : "copyConfigPath")
  // Clears the copied mark two seconds after the latest copy.
  let reset: ReturnType<typeof setTimeout> | undefined
  useEffect(() => {
    return () => clearTimeout(reset)
  }, [])
  const activate = async () => {
    if (store.opening) return
    setStore((store) =>
      produce(store, (d) => {
        d.opening = true
        d.copied = false
      }),
    )
    const session = props.owner.session
    await session.server.client.config
      .get({
        location: {
          directory: props.owner.directory,
        },
      })
      .then(async (entries) => {
        const path = serviceConfigFile(entries, props.service)
        if (!path) throw new Error(ctx.t("configFileMissing"))

        // A local file opens in a side tab beside the session, inside the workspace or not.
        if (local()) {
          if (
            ctx.links.open({
              href: path,
              session,
            })
          )
            return props.owner.onClose?.()
          await ctx.desktop?.reveal(path)
          return
        }
        await system.copy(path)
        setStore((store) =>
          produce(store, (d) => {
            d.copied = true
          }),
        )
        clearTimeout(reset)
        reset = setTimeout(
          () =>
            setStore((store) =>
              produce(store, (d) => {
                d.copied = false
              }),
            ),
          2000,
        )
      })
      .catch((error) =>
        showToast({
          variant: "error",
          title: ctx.t("common.requestFailed"),
          description: error instanceof Error ? error.message : String(error),
        }),
      )
      .finally(() =>
        setStore((store) =>
          produce(store, (d) => {
            d.opening = false
          }),
        ),
      )
  }
  return (
    <Tooltip
      inactive={local()}
      value={<span>{ctx.t(store.copied ? "ui.message.copied" : "ui.message.copy")}</span>}
      placement="top"
      forceOpen={store.copied ? true : undefined}
      className="w-full"
    >
      <button
        type="button"
        className="session-service-config"
        disabled={store.opening}
        onMouseDown={(event) => {
          if (!local()) event.preventDefault()
        }}
        onClick={() => void activate()}
      >
        <Icon
          name={local() ? "settings-gear" : store.copied ? "check" : "outline-copy"}
          className="shrink-0 text-v2-icon-icon-muted"
        />
        <span className="session-summary-label">{label()}</span>
      </button>
    </Tooltip>
  )
}

// Starts a draft session in the global configuration's directory that asks AI Craft to set the service up.
function ServiceSetup(props: { owner: ServiceProps; service: Service }) {
  const ctx = usePlugin()
  const [store, setStore] = useState(() => ({
    opening: false,
  }))
  const start = async () => {
    if (store.opening) return
    setStore((store) =>
      produce(store, (d) => {
        d.opening = true
      }),
    )
    const session = props.owner.session
    await session.server.client.config
      .get({
        location: {
          directory: props.owner.directory,
        },
      })
      .then((entries) => {
        ctx.layout.draft({
          server: session.server.id,
          directory: globalConfigDirectory(entries, props.owner.directory),
          prompt: ctx.t(`setup.${props.service}.prompt`),
        })
        props.owner.onClose?.()
      })
      .catch((error) =>
        showToast({
          variant: "error",
          title: ctx.t("common.requestFailed"),
          description: error instanceof Error ? error.message : String(error),
        }),
      )
      .finally(() =>
        setStore((store) =>
          produce(store, (d) => {
            d.opening = false
          }),
        ),
      )
  }
  return (
    <button type="button" className="session-service-config" disabled={store.opening} onClick={() => void start()}>
      <Icon name="plus" className="shrink-0 text-v2-icon-icon-muted" />
      <span className="session-summary-label">{ctx.t(`setup.${props.service}`)}</span>
    </button>
  )
}
function ServiceEmpty(props: { title: string }) {
  return (
    <div className="session-service-empty">
      <strong>{props.title}</strong>
    </div>
  )
}
function ServiceEmptyFooter(props: { owner: ServiceProps; service: Service }) {
  return (
    <div className="session-service-footer">
      <span className="session-service-config-separator" role="separator" />
      <ServiceSetup owner={props.owner} service={props.service} />
      <ServiceConfigLink owner={props.owner} service={props.service} />
    </div>
  )
}
function pluginLabel(plugin: PluginInfo) {
  if (plugin.id) return plugin.id
  if (plugin.source.type === "package") return plugin.source.target
  if (plugin.source.type === "local") return plugin.source.path
  return plugin.source.type
}
function focusables(root: HTMLElement) {
  return [
    ...root.querySelectorAll<HTMLElement>(
      "button:not(:disabled), input:not(:disabled), a[href], [tabindex]:not([tabindex='-1'])",
    ),
  ]
}
type Point = {
  x: number
  y: number
}
function insideTriangle(point: Point, a: Point, b: Point, c: Point) {
  const side = (p: Point, q: Point) => (q.x - p.x) * (point.y - p.y) - (q.y - p.y) * (point.x - p.x)
  const sides = [side(a, b), side(b, c), side(c, a)]
  return sides.every((value) => value >= 0) || sides.every((value) => value <= 0)
}

// Connects, disconnects, or starts sign-in for one of the session server's MCPs, like the app's MCP toggle.
function useMcpToggle(session: MountedSession, directory: () => string) {
  const ctx = usePlugin()
  const system = ctx.system
  const data = () => session.server.data
  return useMutation({
    mutationFn: async (input: { name: string; enabled: boolean }) => {
      const client = session.server.client
      const source = data()
      const ref = {
        directory: directory(),
      }
      const server = (
        await client.mcp.list({
          location: ref,
        })
      ).data.find((item) => item.name === input.name)
      if (!server) return
      if (!input.enabled) {
        await client.experimental.mcp.disconnect({
          server: input.name,
          location: ref,
        })
      }
      if (input.enabled && server.status.status !== "needs_auth") {
        await client.experimental.mcp.connect({
          server: input.name,
          location: ref,
        })
      }
      source.location.mcp.server.invalidate(ref)
      await source.location.mcp.server.sync(ref)
      const current = source.location.mcp.server.list(ref)?.find((item) => item.name === input.name)
      if (input.enabled && current?.status.status === "needs_auth" && current.integrationID) {
        const integration = await client.integration.get({
          integrationID: current.integrationID,
          location: ref,
        })
        const method = integration.data?.methods.find((item) => item.type === "oauth" && !item.form?.length)
        if (!method || method.type !== "oauth")
          throw new Error(
            ctx.t("mcp.interactiveAuth", {
              name: input.name,
            }),
          )
        const integrationID = current.integrationID
        const attempt = await client.integration.oauth.connect({
          integrationID,
          methodID: method.id,
          location: ref,
        })
        system.openExternal(attempt.data.url)
        if (attempt.data.paste)
          ctx.dialogs.open((dialog) => (
            <McpSignInDialog
              session={session}
              name={input.name}
              integrationID={integrationID}
              attemptID={attempt.data.attemptID}
              url={attempt.data.url}
              lifetime={attempt.data.time.expires - attempt.data.time.created}
              directory={ref.directory}
              onDone={async () => {
                const latest = data()
                latest.location.mcp.server.invalidate(ref)
                latest.location.mcp.resource.invalidate(ref)
                await Promise.all([latest.location.mcp.server.sync(ref), latest.location.mcp.resource.sync(ref)])
                dialog.close()
              }}
            />
          ))
      }
      source.location.mcp.resource.invalidate(ref)
      await source.location.mcp.resource.sync(ref)
      // A successful HTTP response can still leave the MCP connection in a failed state.
      const status = current?.status
      if (status?.status === "failed") throw new Error(`${input.name}: ${status.error}`)
    },
    onError: (error) =>
      showToast({
        variant: "error",
        title: ctx.t("common.requestFailed"),
        description: error instanceof Error ? error.message : String(error),
      }),
  })
}

// The MCPs dialog's error view, for a server the popover lists. It reads the server's own data, so it outlives the
// popover that opened it.
function McpErrorDialog(props: { session: MountedSession; directory: string; name: string; onClose: () => void }) {
  const ctx = usePlugin()
  const toggle = useMcpToggle(props.session, () => props.directory)
  const [copied, setCopied] = useState(false)
  const failure = () => {
    const server = props.session.server.data.location.mcp.server
      .list({
        directory: props.directory,
      })
      ?.find((item) => item.name === props.name)
    return server?.status.status === "failed"
      ? {
          name: server.name,
          error: server.status.error,
        }
      : undefined
  }

  // A successful retry, disabling, or a removed server leaves nothing to show.
  useKeyed(
    () => !!failure(),
    () => undefined,
    {
      otherwise: props.onClose,
    },
  )
  const failureValue = failure()
  return (
    failureValue && (
      <Dialog className="session-mcp-error">
        <DialogHeader>
          <DialogTitleGroup
            title={
              <span dir="auto" className="[overflow-wrap:anywhere]">
                {failureValue.name}
              </span>
            }
            description={ctx.t("mcp.error.status")}
          />
        </DialogHeader>
        <DialogBody className="session-mcp-error-body">
          <ErrorDetails error={failureValue.error}>
            <div className="flex flex-wrap items-center gap-2">
              <Button
                className="error-details-copy"
                variant="ghost-muted"
                icon={copied ? "check" : "copy"}
                onClick={() =>
                  void ctx.system
                    .copy(
                      ctx.t("mcp.error.details", {
                        name: failureValue.name,
                        error: failureValue.error,
                      }),
                    )
                    .then(() => setCopied(true))
                    .catch((error) =>
                      showToast({
                        variant: "error",
                        title: ctx.t("mcp.error.copyFailed"),
                        description: error instanceof Error ? error.message : String(error),
                      }),
                    )
                }
              >
                {ctx.t(copied ? "common.copied" : "mcp.error.copy")}
              </Button>
              <Button
                variant="ghost"
                disabled={toggle.isPending}
                onClick={() =>
                  toggle.mutate({
                    name: props.name,
                    enabled: false,
                  })
                }
              >
                {ctx.t("mcp.error.disable")}
              </Button>
              <Button
                variant="contrast"
                disabled={toggle.isPending}
                onClick={() =>
                  toggle.mutate({
                    name: props.name,
                    enabled: true,
                  })
                }
              >
                {ctx.t("common.retry")}
              </Button>
            </div>
          </ErrorDetails>
        </DialogBody>
      </Dialog>
    )
  )
}

// Waits for an MCP sign-in that also accepts the redirect URL pasted from the browser, for when the browser cannot
// reach the machine running the server (SSH, a remote desktop connection, a container). Like the app's MCPs dialog.
function McpSignInDialog(props: {
  session: MountedSession
  name: string
  integrationID: string
  attemptID: string
  url: string
  /** The attempt's lifetime in milliseconds, from the server's `time`; the two clocks may disagree. */
  lifetime: number
  directory: string
  onDone: () => Promise<void>
}) {
  const ctx = usePlugin()
  const errorID = useId()
  const attempt = () => ({
    integrationID: props.integrationID,
    attemptID: props.attemptID,
    location: {
      directory: props.directory,
    },
  })
  const deadline = Date.now() + props.lifetime
  const [store, setStore] = useState<{
    value: string
    error?: string
    failed?: string
    submitting: boolean
  }>(() => ({
    value: "",
    submitting: false,
  }))
  const [input, setInput] = useState<HTMLInputElement | null>(null)
  let timer: ReturnType<typeof setTimeout> | undefined
  let disposed = false
  let settled = false
  const fail = (message: string) => {
    settled = true
    setStore((store) =>
      produce(store, (d) => {
        d.failed = ctx.t("mcp.signIn.failed", {
          error: message,
        })
      }),
    )
  }
  const poll = async () => {
    const result = await props.session.server.client.integration.oauth
      .status(attempt())
      .then((response) => ({
        ok: true as const,
        status: response.data,
      }))
      .catch((error) => ({
        ok: false as const,
        error,
      }))
    if (disposed) return

    // A failed request says nothing about the attempt, which may still be pending, so keep polling until it expires.
    if (!result.ok) {
      if (Date.now() >= deadline)
        return fail(result.error instanceof Error ? result.error.message : String(result.error))
      timer = setTimeout(() => void poll(), 1_000)
      return
    }
    if (result.status.status === "complete") {
      settled = true
      return props.onDone()
    }
    if (result.status.status === "failed") return fail(result.status.message)
    if (result.status.status === "expired") return fail(ctx.t("mcp.signIn.expired"))
    timer = setTimeout(() => void poll(), 1_000)
  }

  // A rejected paste leaves the attempt waiting; an accepted one settles through the status poll.
  const submit = async (event: { preventDefault(): void }) => {
    event.preventDefault()
    const code = store.value.trim()
    if (!code)
      return setStore((store) =>
        produce(store, (d) => {
          d.error = ctx.t("mcp.signIn.paste.required")
        }),
      )
    setStore((store) =>
      produce(store, (d) => {
        d.error = undefined
        d.submitting = true
      }),
    )
    const error = await props.session.server.client.integration.oauth
      .complete({
        ...attempt(),
        code,
      })
      .then(() => undefined)
      .catch((error) => (error instanceof Error ? error.message : String(error)))
    setStore((store) =>
      produce(store, (d) => {
        d.error = error
        d.submitting = false
      }),
    )
  }
  useEffect(() => {
    input?.focus({
      preventScroll: true,
    })
    void poll()
  }, [])
  // Dismissing the dialog ends the attempt, so a late browser callback cannot connect the server.
  useEffect(() => {
    return () => {
      disposed = true
      clearTimeout(timer)
      if (settled) return
      void props.session.server.client.integration.oauth.cancel(attempt()).catch(() => undefined)
    }
  }, [])
  return (
    <Dialog>
      <DialogHeader>
        <DialogTitleGroup
          title={ctx.t("mcp.signIn.open", {
            name: props.name,
          })}
        />
      </DialogHeader>
      <DialogBody>
        <div className="flex flex-col gap-5 px-3 pb-3 text-[13px] font-[440] leading-5 tracking-[-0.04px] text-v2-text-text-muted">
          <div>
            {ctx.t("mcp.signIn.description", {
              name: props.name,
            })}
          </div>
          {store.failed ? (
            <div role="alert" className="text-v2-state-fg-danger">
              {store.failed}
            </div>
          ) : (
            <div className="flex items-center gap-2">
              <Loader className="size-4 shrink-0 text-v2-icon-icon-muted" />
              <span>{ctx.t("mcp.signIn.waiting")}</span>
            </div>
          )}
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="neutral" icon="arrow-up-right" onClick={() => ctx.system.openExternal(props.url)}>
              {ctx.t("mcp.signIn.openBrowser")}
            </Button>
          </div>
          {!store.failed && (
            <form onSubmit={submit} className="flex flex-col items-start gap-5 self-stretch">
              <label className="flex w-full flex-col gap-2 font-[530] leading-4 text-v2-text-text-base">
                {ctx.t("mcp.signIn.paste.label")}
                <TextInput
                  ref={setInput}
                  className="!w-full"
                  name="redirect"
                  placeholder={ctx.t("mcp.signIn.paste.placeholder")}
                  value={store.value}
                  invalid={store.error !== undefined}
                  aria-describedby={store.error ? errorID : undefined}
                  autoComplete="off"
                  spellCheck={false}
                  onInput={(event) =>
                    setStore((store) =>
                      produce(store, (d) => {
                        d.value = event.currentTarget.value
                        d.error = undefined
                      }),
                    )
                  }
                />
              </label>
              {store.error && (
                <div id={errorID} role="alert" className="-mt-4 text-xs text-v2-state-fg-danger">
                  {store.error}
                </div>
              )}
              <Button type="submit" variant="contrast" disabled={store.submitting}>
                {ctx.t("common.continue")}
              </Button>
            </form>
          )}
        </div>
      </DialogBody>
    </Dialog>
  )
}
