/** @jsxImportSource react */
import { motionTuning } from "@aicraft/ui/motion-tuning"
import { Button } from "@aicraft/ui/button"
import { Icon } from "@aicraft/ui/icon"
import { IconButton } from "@aicraft/ui/icon-button"
import { Loader } from "@aicraft/ui/loader"
import { Schema } from "effect"
import { useEffect, useRef, useState } from "react"
import { ParentProps } from "@aicraft/ui/react"
import { useStore } from "@aicraft/ui/state/react"
import type { SessionInfo } from "@aicraft/client/promise"
import { useServer } from "@/runtime/server/current"
import { useLanguage } from "@/runtime/i18n/language"
import { usePlatform } from "@/runtime/platform/platform"
import { Persist, usePersisted } from "@/runtime/persistence/storage"
import { Persistence } from "@/runtime/persistence/schema"
import en from "@/runtime/i18n/en"
import { useVoice } from "./context"
import "./voice.css"
const toggle = motionTuning.toggle("voice.calls", {
  label: en["experiment.voiceCalls"],
  group: "Voice",
  description: "Call button in the composer",
  target: ".voice-call-action",
  experiment: true,
  value: false,
})

// Where the panel was dragged to, as an offset from its bottom-right home.
const PanelState = Persistence.struct({
  x: Schema.Number,
  y: Schema.Number,
  expanded: Schema.Boolean,
})
export function VoiceComposer(
  props: ParentProps<{
    session: SessionInfo | undefined
  }>,
) {
  const voice = useVoice()
  const server = useServer()
  const language = useLanguage()
  const platform = usePlatform()

  // The experiment switch is owned by motion-tuning, which is outside React, so this
  // mirrors its current value and follows its changes.
  const [enabled, setEnabled] = useState(false)
  useEffect(() => {
    setEnabled(toggle())
    return motionTuning.subscribe(() => setEnabled(toggle()))
  }, [])
  const shows = platform.platform === "desktop" && import.meta.env.VITE_AICRAFT_CHANNEL !== "prod" && enabled

  // Tells the open call which session is on screen. A session it already knows is
  // skipped by the machine, so this only has to run when the session changes.
  const session = props.session
  useEffect(() => {
    if (session) voice.syncSession(server.key, session)
  }, [session, server.key])
  return (
    <>
      {props.children}
      {shows && session && voice.view.canStart && (
        <div className="voice-call-action">
          <Button size="small" variant="ghost" onClick={() => voice.start(server.key, server.ctx, session)}>
            {language.t("voice.call")}
          </Button>
        </div>
      )}
    </>
  )
}

/** The call's floating panel. It sits beside the composer, never replaces it, and can be dragged anywhere. */
export function VoiceOverlay() {
  const voice = useVoice()
  return voice.view.panelOpen ? <VoicePanel /> : null
}
function VoicePanel() {
  const voice = useVoice()
  const language = useLanguage()
  const panel = useRef<HTMLElement>(null)
  const [stored, setStored, , ready] = usePersisted(Persist.global("voice.panel"), PanelState, {
    x: 0,
    y: 0,
    expanded: false,
  })
  // The stored position is a store, not component state: `useStore` is what makes a drag
  // repaint the panel.
  const position = useStore(stored, (state) => state)
  const canWrite = ready()

  // How far the panel can move while staying inside the window, read once per drag rather than every frame.
  const bounds = () => {
    const element = panel.current
    if (!element) return { x: [0, 0], y: [0, 0] }
    const rect = element.getBoundingClientRect()
    return {
      x: [position.x - rect.left, position.x + window.innerWidth - rect.right],
      y: [position.y - rect.top, position.y + window.innerHeight - rect.bottom],
    }
  }
  const clamp = (limits: ReturnType<typeof bounds>, x: number, y: number) => ({
    x: Math.min(Math.max(x, limits.x[0]), Math.max(limits.x[0], limits.x[1])),
    y: Math.min(Math.max(y, limits.y[0]), Math.max(limits.y[0], limits.y[1])),
  })

  // Before stored state loads, a write would mark the store edited and drop the saved position.
  const settle = () => {
    if (!canWrite) return
    const next = clamp(bounds(), position.x, position.y)
    if (next.x !== position.x || next.y !== position.y) setStored(next)
  }
  const grab = (event: React.PointerEvent<HTMLElement>) => {
    const element = panel.current
    if (
      event.button !== 0 ||
      !element ||
      !(event.target instanceof Element) ||
      event.target.closest("button") ||
      onScrollbar(event.nativeEvent)
    )
      return
    event.preventDefault()
    const limits = bounds()
    const start = {
      x: event.clientX - position.x,
      y: event.clientY - position.y,
    }
    element.setPointerCapture(event.pointerId)
    const move = (moved: PointerEvent) => setStored(clamp(limits, moved.clientX - start.x, moved.clientY - start.y))
    const drop = () => {
      element.removeEventListener("pointermove", move)
      element.removeEventListener("pointerup", drop)
      element.removeEventListener("pointercancel", drop)
      element.removeEventListener("lostpointercapture", drop)
    }
    element.addEventListener("pointermove", move)
    element.addEventListener("pointerup", drop)
    element.addEventListener("pointercancel", drop)
    element.addEventListener("lostpointercapture", drop)
  }

  // A saved position from a larger window is pulled back on screen when the panel resizes or
  // storage finishes loading.
  useEffect(() => {
    const element = panel.current
    if (!element) return
    const observer = new ResizeObserver(settle)
    observer.observe(element)
    window.addEventListener("resize", settle)
    return () => {
      observer.disconnect()
      window.removeEventListener("resize", settle)
    }
  }, [canWrite])
  const speaker = (value: "user" | "assistant") => language.t(value === "user" ? "voice.you" : "voice.assistant")
  return (
    <section
      ref={panel}
      className="voice-panel"
      aria-label={language.t("voice.panel")}
      style={{
        transform: `translate(${position.x}px, ${position.y}px)`,
      }}
      onPointerDown={grab}
      // Pointer presses never move focus, so typing in the composer carries on while the call is controlled.
      onMouseDown={(event) => {
        if (!onScrollbar(event.nativeEvent)) event.preventDefault()
      }}
    >
      <div className="voice-controls">
        <meter
          className="voice-level"
          min={0}
          max={1}
          value={voice.view.level}
          aria-label={language.t("voice.level")}
        />
        <span className="voice-title">{voice.view.title}</span>
        {voice.view.canRejoin && (
          <Button size="small" variant="outline" onClick={voice.rejoin}>
            {language.t("voice.rejoin")}
          </Button>
        )}
        <Button
          size="small"
          variant="ghost"
          disabled={!voice.view.canMute}
          aria-pressed={voice.view.muted}
          onClick={voice.mute}
        >
          {language.t(voice.view.muted ? "voice.unmute" : "voice.mute")}
        </Button>
        <Button size="small" variant="ghost" onClick={voice.end}>
          {language.t("voice.end")}
        </Button>
        <IconButton
          type="button"
          size="small"
          variant="ghost-muted"
          icon={<Icon name={position.expanded ? "chevron-down" : "chevron-up"} />}
          aria-expanded={position.expanded}
          aria-label={language.t(position.expanded ? "voice.captions.hide" : "voice.captions.show")}
          onClick={() => setStored("expanded", !position.expanded)}
        />
      </div>
      {voice.view.connecting && (
        <p className="voice-status" role="status">
          <Loader className="size-3.5 shrink-0" />
          {language.t("voice.connecting")}
        </p>
      )}
      {voice.view.failure && (
        <p className="voice-status" role="alert">
          {language.t(`voice.failure.${voice.view.failure}`)}
        </p>
      )}
      {position.expanded ? (
        <div className="voice-captions" data-scrollable>
          {voice.view.captions.map((caption) => (
            <p className="voice-caption">
              <span>{speaker(caption.speaker)}</span> {caption.text}
            </p>
          ))}
        </div>
      ) : (
        voice.view.latestCaption && (
          <p className="voice-caption voice-latest">
            <span>{speaker(voice.view.latestCaption.speaker)}</span> {voice.view.latestCaption.text}
          </p>
        )
      )}
    </section>
  )
}

// A press on a scroll container's own scrollbar lands outside its client box; it scrolls rather than drags.
function onScrollbar(event: MouseEvent) {
  const target = event.target
  return (
    target instanceof HTMLElement &&
    target.hasAttribute("data-scrollable") &&
    (event.offsetX >= target.clientWidth || event.offsetY >= target.clientHeight)
  )
}
