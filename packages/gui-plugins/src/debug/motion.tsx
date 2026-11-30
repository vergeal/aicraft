/** @jsxImportSource react */
import { createPortal } from "react-dom"
import { clsx } from "clsx"
import { useEffect, useMemo, useState } from "react"
import { createRemoteControls, type ControlDescriptor, type State, type Value } from "knobs"
import { KnobsPanel } from "knobs/react"
import { Icon } from "@aicraft/ui/icon"
import { IconButton } from "@aicraft/ui/icon-button"
import { springStyle } from "@aicraft/ui/motion/solid"
import { motionPresets, motionTuning, type MotionKnob } from "@aicraft/ui/motion-tuning"
import {
  activeFeaturePreset,
  applyFeaturePreset,
  featureChanged,
  featureControls,
  featurePresets,
  motionFeatures,
  reset,
  resetFeature,
  type MotionFeature,
} from "@aicraft/ui/motion-tuning-features"
import { applyMotion } from "@aicraft/ui/motion-tuning-fields"
import { usePlugin } from "@aicraft/aix/gui"
// Where the panel was dragged to, as an offset from its bottom-right home, its width, and the feature it last showed;
// kept per device.
const key = "aicraft.motion.panel"

// From this width the list and the open feature sit side by side.
const wideAt = 560

// The push between the list and a feature's page: no bounce, transform and opacity only.
const push = {
  omega: (2 * Math.PI) / 0.34,
  zeta: 1,
}

/**
 * The Knobs panel, docked above the debug bar's right end until its header is dragged: a list of the app's features
 * under their areas, each opening to a page with its presets, its controls on one grid, Replay, Focus and Reset. Wide
 * enough, the list and the page sit side by side.
 */
export default function Motion(props: { title: string; onClose: () => void }) {
  const ctx = usePlugin()
  let container!: HTMLDivElement
  const saved = load()
  const offset = {
    x: saved.x,
    y: saved.y,
  }
  const [width, setWidth] = useState(saved.width)
  const [selected, setSelected] = useState(saved.feature)
  const [pushed, setPushed] = useState(false)
  const [stack, setStack] = useState<HTMLDivElement | null>(null)
  // The registry isn't reactive; this ticks on every registration and edit, including the debug bar's.
  const [live, setLive] = useState(0)
  useEffect(() => {
    return motionTuning.subscribe(() => setLive((value) => value + 1))
  }, [])
  const areas = useMemo(() => {
    live
    return motionFeatures()
  }, [live])
  const features = () => areas.flatMap((area) => area.features)
  const wide = () => width >= wideAt
  const feature = () => features().find((item) => item.key === selected) ?? (wide() ? features()[0] : undefined)
  const show = outline()
  let focusing: ReturnType<typeof setTimeout> | undefined
  useEffect(() => {
    return () => {
      clearTimeout(focusing)
      show(undefined)
    }
  }, [])
  springStyle(
    () => stack ?? undefined,
    () => ({
      push: pushed ? 1 : 0,
    }),
    (element, value) => {
      element.style.setProperty("--push", `${value.push}`)
      element.toggleAttribute("data-home", value.push === 0 && !pushed)
    },
    push,
  )

  // A pushed page makes the list inert before the pointer leaves its row, so the hover outline is cleared here.
  const open = (item: MotionFeature) => {
    show(undefined)
    setSelected(item.key)
    setPushed(true)
    save({
      ...offset,
      width: width,
      feature: item.key,
    })
    if (wide()) return
    // Shown now rather than on the spring's next frame, so focus can land in the page.
    stack?.removeAttribute("data-home")
    container.querySelector<HTMLElement>("[data-motion-page] button")?.focus({
      preventScroll: true,
    })
  }
  const back = () => {
    setPushed(false)
    container.querySelector<HTMLElement>(`[data-motion-feature="${CSS.escape(selected ?? "")}"]`)?.focus({
      preventScroll: true,
    })
  }
  const focus = (target: string) => {
    clearTimeout(focusing)
    document.querySelector(target)?.scrollIntoView({
      block: "nearest",
      inline: "nearest",
    })
    show(undefined)
    show(target)
    focusing = setTimeout(() => show(undefined), 1600)
  }
  const escape = (event: {
    key: string
    defaultPrevented: boolean
    preventDefault(): void
    stopPropagation(): void
  }) => {
    if (event.key !== "Escape" || event.defaultPrevented) return
    event.preventDefault()
    event.stopPropagation()
    if (!wide() && pushed) return back()
    props.onClose()
  }
  const place = () => (container.style.transform = `translate(${offset.x}px, ${offset.y}px)`)

  // Moves by at most what keeps the whole panel in the window, reading layout once rather than every frame.
  const bounds = () => {
    const rect = container.getBoundingClientRect()
    return {
      x: [offset.x - rect.left, offset.x + window.innerWidth - rect.right],
      y: [offset.y - rect.top, offset.y + window.innerHeight - rect.bottom],
    }
  }
  const clamp = (limits: ReturnType<typeof bounds>, x: number, y: number) => {
    offset.x = Math.min(Math.max(x, limits.x[0]), Math.max(limits.x[0], limits.x[1]))
    offset.y = Math.min(Math.max(y, limits.y[0]), Math.max(limits.y[0], limits.y[1]))
    place()
  }
  const settle = () => {
    clamp(bounds(), offset.x, offset.y)
    save({
      ...offset,
      width: width,
      feature: selected,
    })
  }
  const grab = (event: {
    button: number
    target: EventTarget | null
    currentTarget: HTMLElement
    pointerId: number
    clientX: number
    clientY: number
    preventDefault(): void
  }) => {
    if (event.button !== 0) return
    if (event.target instanceof Element && event.target.closest("button")) return
    const header = event.currentTarget
    event.preventDefault()
    const limits = bounds()
    const start = {
      x: event.clientX - offset.x,
      y: event.clientY - offset.y,
    }
    header.setPointerCapture(event.pointerId)
    const move = (moved: PointerEvent) => clamp(limits, moved.clientX - start.x, moved.clientY - start.y)
    const drop = () => {
      header.removeEventListener("pointermove", move)
      header.removeEventListener("pointerup", drop)
      header.removeEventListener("pointercancel", drop)
      settle()
    }
    header.addEventListener("pointermove", move)
    header.addEventListener("pointerup", drop)
    header.addEventListener("pointercancel", drop)
  }

  // The left edge resizes; the right edge stays where it is.
  const resize = (event: {
    button: number
    currentTarget: HTMLDivElement
    pointerId: number
    clientX: number
    preventDefault(): void
  }) => {
    if (event.button !== 0) return
    const edge = event.currentTarget
    event.preventDefault()
    const start = {
      x: event.clientX,
      width: width,
    }
    edge.setPointerCapture(event.pointerId)
    const move = (moved: PointerEvent) =>
      setWidth(Math.round(Math.min(Math.max(320, start.width + start.x - moved.clientX), window.innerWidth - 24)))
    const drop = () => {
      edge.removeEventListener("pointermove", move)
      edge.removeEventListener("pointerup", drop)
      edge.removeEventListener("pointercancel", drop)
      settle()
    }
    edge.addEventListener("pointermove", move)
    edge.addEventListener("pointerup", drop)
    edge.addEventListener("pointercancel", drop)
  }
  useEffect(() => {
    place()
    const observer = new ResizeObserver(settle)
    observer.observe(container)
    window.addEventListener("resize", settle)
    return () => {
      observer.disconnect()
      window.removeEventListener("resize", settle)
    }
  }, [])
  const list = () => (
    <div className="pb-3">
      {areas.map((area) => (
        <section>
          <h3 className="px-4 pb-1.5 pt-4 text-[12px] font-semibold uppercase leading-4 tracking-[0.06em] text-v2-text-text-faint">
            {area.area}
          </h3>
          {area.features.map((item) => (
            <button
              type="button"
              data-motion-feature={item.key}
              aria-current={wide() && feature()?.key === item.key ? "page" : undefined}
              className="grid min-h-12 w-full grid-cols-[minmax(0,1fr)_16px_16px] items-center gap-x-2 border-t border-v2-border-border-muted px-4 py-1.5 text-start hover:bg-v2-overlay-simple-overlay-hover focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-v2-border-border-focus aria-[current=page]:bg-v2-overlay-simple-overlay-hover"
              onPointerEnter={() => {
                clearTimeout(focusing)
                show(item.target)
              }}
              onPointerLeave={() => show(undefined)}
              onClick={() => open(item)}
            >
              <span className="min-w-0">
                <span className="flex items-baseline gap-2 text-[16px] font-medium leading-5 text-v2-text-text-base">
                  <span className="truncate">{item.name}</span>
                  {item.switch?.value === false && (
                    <span className="text-[12px] font-medium text-v2-text-text-faint">{ctx.t("motion.off")}</span>
                  )}
                  {item.modes.find((mode) => mode.value)?.label && (
                    <span className="text-[12px] font-medium text-v2-text-text-faint">
                      {item.modes.find((mode) => mode.value)?.label}
                    </span>
                  )}
                </span>
                {item.description && (
                  <span className="block truncate text-[13px] leading-[18px] text-v2-text-text-faint">
                    {item.description}
                  </span>
                )}
              </span>
              <span className="grid size-4 place-items-center">
                {featureChanged(item) && <span className="size-1.5 rounded-full bg-v2-icon-icon-accent" />}
              </span>
              {!wide() ? (
                <Icon name="outline-chevron-right" size="small" className="text-v2-icon-icon-faint rtl:-scale-x-100" />
              ) : (
                <span />
              )}
            </button>
          ))}
        </section>
      ))}
    </div>
  )
  const current = feature()
  const page = () =>
    current && <FeaturePage feature={current} live={live} back={wide() ? undefined : back} onFocus={focus} />
  return createPortal(
    <div
      ref={(el) => {
        if (el) container = el
      }}
      className="pointer-events-auto fixed bottom-10 right-3 z-50 flex h-[min(600px,calc(100vh-6rem))] flex-col overflow-hidden rounded-[10px] border border-v2-border-border-muted bg-v2-background-bg-base text-v2-text-text-base shadow-[var(--v2-elevation-floating)]"
      style={{
        width: `${width}px`,
      }}
      onKeyDown={escape}
    >
      <div
        className="absolute inset-y-0 left-0 z-10 w-1.5 cursor-ew-resize touch-none"
        aria-hidden="true"
        onPointerDown={resize}
      />
      <header
        className="flex h-10 shrink-0 cursor-grab touch-none items-center justify-between gap-2 border-b border-v2-border-border-muted ps-4 pe-1.5"
        onPointerDown={grab}
      >
        <h2 className="text-[15px] font-semibold leading-5">{props.title}</h2>
        <IconButton
          size="small"
          variant="ghost-muted"
          icon={<Icon name="close" />}
          aria-label={ctx.t("motion.close")}
          onClick={() => props.onClose()}
        />
      </header>
      {!wide() ? (
        <div
          ref={setStack}
          className="group/stack relative min-h-0 flex-1 overflow-hidden [--dir:1] rtl:[--dir:-1]"
          data-home=""
        >
          <div
            className="absolute inset-0 overflow-y-auto"
            inert={pushed}
            style={{
              transform: "translateX(calc(var(--push, 0) * -30% * var(--dir)))",
              opacity: "calc(1 - var(--push, 0) * 0.6)",
            }}
          >
            {list()}
          </div>
          <div
            data-motion-page=""
            className="absolute inset-0 overflow-y-auto bg-v2-background-bg-base group-data-[home]/stack:invisible"
            inert={!pushed}
            style={{
              transform: "translateX(calc((1 - var(--push, 0)) * 100% * var(--dir)))",
            }}
          >
            {page()}
          </div>
        </div>
      ) : (
        <div className="grid min-h-0 flex-1 grid-cols-[240px_minmax(0,1fr)]">
          <div className="min-h-0 overflow-y-auto border-e border-v2-border-border-muted">{list()}</div>
          <div className="min-h-0 overflow-y-auto">{page()}</div>
        </div>
      )}
    </div>,
    document.body,
  )
}
function FeaturePage(props: {
  feature: MotionFeature
  live: number
  back?: () => void
  onFocus: (target: string) => void
}) {
  // knobs fixes a store's presets when it's made, so a new store is made whenever the rows, the mode or the replays
  // change.
  const back = props.back
  // 换到另一个特性页时 rows 必须跟着换；冻结首渲染会把第一个特性页的旋钮一直显示在这里。
  const rows = useMemo(() => {
    return {
      feature: props.feature,
      mode: props.feature.modes.find((item) => item.value),
      controls: featureControls(props.feature),
    }
  }, [props.feature])
  return (
    <div className="pb-3">
      {back && (
        <button
          type="button"
          className="flex h-9 items-center gap-0.5 ps-2.5 pe-3 text-[15px] font-medium text-v2-text-text-muted hover:text-v2-text-text-base"
          onClick={() => back()}
        >
          <Icon name="outline-chevron-right" size="small" className="-scale-x-100 rtl:scale-x-100" />
          <span>{props.feature.area}</span>
        </button>
      )}
      <h3
        className={clsx({
          "px-4 text-[17px] font-semibold leading-5": true,
          "pt-3": !props.back,
        })}
      >
        {props.feature.name}
      </h3>
      {props.feature.description && (
        <p className="px-4 text-[13px] leading-[18px] text-v2-text-text-muted">{props.feature.description}</p>
      )}
      {rows && (
        <FeatureKnobs
          feature={rows.feature}
          mode={rows.mode}
          controls={rows.controls}
          live={props.live}
          onFocus={props.onFocus}
        />
      )}
    </div>
  )
}

/**
 * A feature's knobs as one embedded knobs group bound to the registry: Replay and Focus beside its reset and die, its
 * presets, and its rows. Choosing a preset goes through the feature model, so a mode turns on as it does from
 * anywhere else.
 */
function FeatureKnobs(props: {
  feature: MotionFeature
  mode?: MotionKnob
  controls: MotionKnob[]
  live: number
  onFocus: (target: string) => void
}) {
  const ctx = usePlugin()
  const feature = props.feature
  const group = feature.key
  const toggle = feature.switch
  const knobs = [...(toggle ? [toggle] : []), ...props.controls]
  const byId = new Map(knobs.map((item) => [item.id, item]))
  // While a mode is on, the spring presets don't move its springs; choosing one turns the mode off first.
  const springs = props.mode ? [] : props.controls.flatMap((item) => (item.kind === "spring" ? [item] : []))
  const presets = featurePresets(feature).filter((preset) => preset !== "shipped")
  const preset = (id: string): State => {
    if (id !== "snappy" && id !== "smooth" && id !== "calm") return {}
    return Object.fromEntries(
      springs.map((item) => [
        item.id,
        {
          ...item.presets[id],
        },
      ]),
    )
  }
  const target = feature.target
  const groupActions = () => [
    // One trigger is Replay; several replay on their own, each named for what it moves.
    ...feature.actions.map((item) => ({
      label: feature.actions.length === 1 ? ctx.t("motion.replay") : item.label,
      icon: "retrigger",
      run: () => item.run(),
    })),
    ...(target
      ? [
          {
            label: ctx.t("motion.focus"),
            icon: "target",
            run: () => props.onFocus(target),
          },
        ]
      : []),
  ]

  // Everything but the switch dims while it's off.
  const off = toggle ? (values: State) => values[toggle.id] === false : undefined
  const descriptors = knobs.map((item) =>
    item === toggle ? descriptor(item, group, ctx.t("motion.enabled")) : descriptor(item, group, item.label, off),
  )
  const values = () => {
    props.live
    return Object.fromEntries(knobs.map((item) => [item.id, item.value]))
  }
  const set = (key: string, value: Value | null) => {
    const item = byId.get(key)

    // With nullDefaults off, null never arrives; resets reach onReset.
    if (!item || value === null) return

    // SAFETY: each key's descriptor was made from its knob, so knobs sends that knob's kind of value.
    applyMotion(item, value as MotionKnob["value"])
  }
  const controls = createRemoteControls(`aicraft-motion-${group}`, descriptors, {
    values: values(),
    // Beta is a production build, where knobs resolves its production entry: the panel mounts only when shipped.
    ship: () => import("knobs/panel"),
    nullDefaults: false,
    echo: 0,
    persist: "none",
    storage: null,
    defaultLabel: ctx.t("motion.shipped"),
    groupLabels: {
      [group]: feature.name,
    },
    presetLabels: {
      ...motionPresets,
      ...Object.fromEntries(feature.modes.map((item) => [item.id, item.label])),
    },
    scopedPresets:
      presets.length > 0
        ? {
            [group]: Object.fromEntries(presets.map((id) => [id, preset(id)])),
          }
        : undefined,
    onSet: set,
    onSetBatch: (changes) => changes.forEach((change) => set(change.key, change.value)),
    // A group's reset is the feature's, modes included.
    onReset: (scope) => {
      if (!scope.key) return resetFeature(feature)
      const item = byId.get(scope.key)
      if (item) reset(item)
    },
  })

  // Shows the preset the registry is on: a mode, or what its values match.
  const current = activeFeaturePreset(feature)
  if (current && current !== "shipped" && presets.includes(current))
    controls.preset(current, {
      scope: group,
    })
  let chosen = controls.activePreset(group)?.id

  // A chip chosen in the strip applies through the feature model, which turns modes on and off.
  useEffect(() => {
    return controls.subscribe(() => {
      const next = controls.activePreset(group)?.id
      if (next === chosen) return
      chosen = next

      // The Shipped chip clears the scope's active preset.
      applyFeaturePreset(feature, next ?? "shipped")
    })
  }, [])
  return (
    // Inset so the rows' labels line up with the page's title.
    <div className="px-2 pt-1">
      <KnobsPanel
        controls={controls}
        values={values()}
        theme={document.documentElement.dataset.colorScheme === "light" ? "light" : "dark"}
        embed
        surface="flat"
        groups={[group]}
        groupActions={groupActions}
        hints="panel"
        session={false}
      />
    </div>
  )
}
function descriptor(
  item: MotionKnob,
  group: string,
  label = item.label,
  disabled?: (values: State) => boolean,
): ControlDescriptor {
  // Experiments are the design under test, not tuning: presets leave them be.
  const meta = {
    key: item.id,
    label,
    group,
    description: item.description,
    inPresets: item.experiment ? (false as const) : undefined,
    disabled,
  }
  if (item.kind === "number")
    return {
      ...meta,
      kind: "number",
      default: item.initial,
      min: item.min,
      max: item.max,
      step: item.step,
      unit: item.unit,
    }
  if (item.kind === "choice")
    return {
      ...meta,
      kind: "choice",
      default: item.initial,
      choices: item.options.map((option) => ({
        id: option,
        label: item.labels[option] ?? option,
      })),
    }
  if (item.kind === "toggle" || item.kind === "mode")
    return {
      ...meta,
      kind: "toggle",
      default: item.initial,
    }
  if (item.kind === "spring")
    return {
      ...meta,
      kind: "spring",
      default: {
        ...item.initial,
      },
    }
  return {
    ...meta,
    kind: "easing",
    default: [...item.initial],
  }
}

// Frames the part of the app a feature changes: a pointer-transparent outline that fades in and out. Its rects are read
// once per change of target, never per frame.
function outline() {
  const frames: HTMLElement[] = []
  let current: string | undefined
  const clear = () =>
    frames.splice(0).forEach((frame) => {
      frame.style.opacity = "0"
      setTimeout(() => frame.remove(), 200)
    })
  return (target: string | undefined) => {
    if (target === current) return
    current = target
    clear()
    if (!target) return
    document.querySelectorAll(target).forEach((element) => {
      const rect = element.getBoundingClientRect()
      if (rect.width === 0 || rect.height === 0) return
      const frame = document.body.appendChild(document.createElement("div"))
      frame.style.cssText = `position:fixed;z-index:60;pointer-events:none;opacity:0;transition:opacity .15s;border-radius:6px;
        left:${rect.left - 3}px;top:${rect.top - 3}px;width:${rect.width + 6}px;height:${rect.height + 6}px;
        border:1.5px solid var(--v2-border-border-focus);background:color-mix(in srgb, var(--v2-border-border-focus) 10%, transparent)`
      requestAnimationFrame(() => (frame.style.opacity = "1"))
      frames.push(frame)
    })
  }
}
function load() {
  try {
    const saved = JSON.parse(localStorage.getItem(key) ?? "{}")
    return {
      x: Number(saved.x) || 0,
      y: Number(saved.y) || 0,
      width: Number(saved.width) || 360,
      feature: saved.feature ? String(saved.feature) : undefined,
    }
  } catch {
    return {
      x: 0,
      y: 0,
      width: 360,
      feature: undefined,
    }
  }
}
function save(state: { x: number; y: number; width: number; feature: string | undefined }) {
  try {
    localStorage.setItem(key, JSON.stringify(state))
  } catch {}
}
