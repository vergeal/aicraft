import { createSignal } from "solid-js"
import { render } from "solid-js/web"
import { Icon } from "@aicraft/ui/icon"
import { IconButton } from "@aicraft/ui/icon-button"

/** How far a diagram zooms in from its fitted size. */
const MAX_SCALE = 4

/** One button press zooms by this factor; the wheel and the gesture follow the hand instead. */
const STEP = 1.5

const FIT = { scale: 1, x: 0, y: 0 } as const

type DiagramView = { scale: number; x: number; y: number }

type DiagramLabels = { zoomIn: string; zoomOut: string; fit: string }

/**
 * The labels live here because the controls render into a detached root, where the i18n context is not available:
 * the markdown surface pushes its translations in whenever it renders, and every control reads this signal.
 */
const [labels, setLabels] = createSignal<DiagramLabels>({ zoomIn: "Zoom in", zoomOut: "Zoom out", fit: "Fit to width" })

export function syncDiagramLabels(next: DiagramLabels) {
  const previous = labels()

  if (previous.zoomIn === next.zoomIn && previous.zoomOut === next.zoomOut && previous.fit === next.fit) return
  setLabels(next)
}

export type DiagramController = {
  readonly view: () => DiagramView
  setSvg(markup: string): void
  zoomBy(factor: number): void
  reset(): void
  dispose(): void
}

const controllers = new WeakMap<Element, DiagramController>()

export function setDiagramSvg(host: HTMLElement, markup: string) {
  const controller = controllers.get(host) ?? createDiagramController(host)

  controllers.set(host, controller)
  controller.setSvg(markup)
}

export function disposeDiagram(host: Element) {
  controllers.get(host)?.dispose()
  controllers.delete(host)
}

/**
 * Pan and zoom for a rendered diagram. The SVG keeps its fitted layout size and only transforms, so the transcript
 * never reflows while it is read; drag pans, Cmd/Ctrl + wheel zooms at the cursor, and a double click toggles between
 * the fitted size and 200%. The controls carry the same actions for a pointer that cannot gesture.
 */
function createDiagramController(host: HTMLElement): DiagramController {
  const viewport = document.createElement("div")
  viewport.dataset.slot = "markdown-diagram-viewport"
  const controls = document.createElement("div")
  controls.dataset.slot = "markdown-diagram-controls"
  host.append(viewport, controls)

  const [view, setView] = createSignal<DiagramView>(FIT)
  let svg: SVGSVGElement | undefined
  let drag: { id: number; x: number; y: number } | undefined

  // The rendered rect carries the current transform, so undo the scale to recover the fitted size the clamp uses.
  const fitted = () => {
    if (!svg) return
    const rect = svg.getBoundingClientRect()
    const scale = view().scale

    return { width: rect.width / scale, height: rect.height / scale }
  }

  const limits = () => {
    const size = fitted()

    if (!size) return

    return {
      width: size.width,
      height: size.height,
      viewportWidth: viewport.clientWidth,
      viewportHeight: viewport.clientHeight,
    }
  }

  const apply = (next: DiagramView) => {
    setView(next)

    if (!svg) return
    svg.style.transform = `translate(${next.x}px, ${next.y}px) scale(${next.scale})`
    host.toggleAttribute("data-zoomed", next.scale > 1)
  }

  const clamp = (next: DiagramView): DiagramView => {
    const bounds = limits()

    if (!bounds) return next

    return {
      scale: next.scale,
      x: clampAxis(next.x, bounds.width * next.scale, bounds.viewportWidth),
      y: clampAxis(next.y, bounds.height * next.scale, bounds.viewportHeight),
    }
  }

  const zoomAt = (scale: number, anchor: { x: number; y: number }) => {
    const current = view()
    const target = Math.min(MAX_SCALE, Math.max(1, scale))
    const ratio = target / current.scale

    apply(
      clamp({
        scale: target,
        x: anchor.x - (anchor.x - current.x) * ratio,
        y: anchor.y - (anchor.y - current.y) * ratio,
      }),
    )
  }

  // The anchor is the viewport center, so a button zoom keeps the middle of the diagram in place.
  const zoomBy = (factor: number) => zoomAt(view().scale * factor, { x: 0, y: 0 })
  const reset = () => apply(FIT)

  const wheel = (event: WheelEvent) => {
    // A plain wheel scrolls the transcript. Only the platform zoom gesture scales the diagram.
    if (!event.ctrlKey && !event.metaKey) return
    event.preventDefault()
    const rect = viewport.getBoundingClientRect()
    const anchor = {
      x: event.clientX - (rect.left + rect.width / 2),
      y: event.clientY - (rect.top + rect.height / 2),
    }

    zoomAt(view().scale * Math.exp(-Math.min(30, Math.max(-30, event.deltaY)) / 100), anchor)
  }

  const pointerDown = (event: PointerEvent) => {
    if (event.button !== 0 || view().scale <= 1) return
    drag = { id: event.pointerId, x: event.clientX, y: event.clientY }
    viewport.setPointerCapture(event.pointerId)
    host.setAttribute("data-dragging", "")
    event.preventDefault()
  }

  const pointerMove = (event: PointerEvent) => {
    if (!drag || event.pointerId !== drag.id) return
    const current = view()
    const next = clamp({
      scale: current.scale,
      x: current.x + event.clientX - drag.x,
      y: current.y + event.clientY - drag.y,
    })

    drag.x = event.clientX
    drag.y = event.clientY
    apply(next)
  }

  const pointerUp = (event: PointerEvent) => {
    if (!drag || event.pointerId !== drag.id) return
    drag = undefined
    host.removeAttribute("data-dragging")
  }

  const doubleClick = () => {
    if (view().scale > 1) return reset()

    zoomAt(2, { x: 0, y: 0 })
  }

  viewport.addEventListener("wheel", wheel, { passive: false })
  viewport.addEventListener("pointerdown", pointerDown)
  viewport.addEventListener("pointermove", pointerMove)
  viewport.addEventListener("pointerup", pointerUp)
  viewport.addEventListener("pointercancel", pointerUp)
  viewport.addEventListener("dblclick", doubleClick)

  const setSvg = (markup: string) => {
    if (viewport.dataset.markup === markup) return
    viewport.dataset.markup = markup
    viewport.innerHTML = markup
    svg = viewport.querySelector<SVGSVGElement>("svg") ?? undefined
    apply(FIT)
  }

  const controller: DiagramController = { view, setSvg, zoomBy, reset, dispose }
  const disposeControls = render(() => <DiagramControls controller={controller} />, controls)

  function dispose() {
    disposeControls()
    viewport.remove()
    controls.remove()
  }

  return controller
}

function DiagramControls(props: { controller: DiagramController }) {
  const percent = () => Math.round(props.controller.view().scale * 100)

  return (
    <>
      <IconButton
        type="button"
        size="small"
        variant="ghost"
        aria-label={labels().zoomOut}
        title={labels().zoomOut}
        disabled={props.controller.view().scale <= 1}
        icon={<Icon name="outline-magnifier-minus" />}
        onClick={() => props.controller.zoomBy(1 / STEP)}
      />
      <button
        type="button"
        data-slot="markdown-diagram-zoom"
        aria-label={labels().fit}
        title={labels().fit}
        onClick={() => props.controller.reset()}
      >
        {percent()}%
      </button>
      <IconButton
        type="button"
        size="small"
        variant="ghost"
        aria-label={labels().zoomIn}
        title={labels().zoomIn}
        disabled={props.controller.view().scale >= MAX_SCALE}
        icon={<Icon name="outline-magnifier-plus" />}
        onClick={() => props.controller.zoomBy(STEP)}
      />
    </>
  )
}

/** Keeps a zoomed diagram covering its viewport on each overflowing axis and centered on each fitted one. */
function clampAxis(offset: number, size: number, viewport: number) {
  const limit = Math.max(0, (size - viewport) / 2)

  return Math.min(Math.max(offset, -limit), limit) + 0
}
