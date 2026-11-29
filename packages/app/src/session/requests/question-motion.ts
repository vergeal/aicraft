/** @jsxImportSource react */
import { useSyncExternalStore } from "react"
import { observeReducedMotion, prefersReducedMotion } from "@aicraft/ui/motion"
import { motionTuning } from "@aicraft/ui/motion-tuning"

// The question dock's motion (the switch between questions, the rolling count, the sliding progress bar, the footer
// buttons, and the dock opening, closing and folding) is off unless this knob is on. Off, every change lands on the
// frame it happens, and none of the animated code runs.
const toggle = motionTuning.toggle("question.motion", {
  label: "Question dock motion",
  group: "Timeline",
  subsection: "Question",
  description: "Moving between questions, and the dock opening, closing and folding",
  target: '[data-component="dock-prompt"][data-kind="question"]',
  value: false,
})
const read = () => toggle() && !prefersReducedMotion()

// Two external sources decide this value and non-rendering code reads it, so it lives at module level as a mirrored
// boolean plus the subscription a component reads it through.
let motion = read()
const listeners = new Set<() => void>()
const publish = () => {
  const next = read()
  if (next === motion) return
  motion = next
  for (const listener of listeners) listener()
}
motionTuning.subscribe(publish)
observeReducedMotion(publish)

const subscribe = (listener: () => void) => {
  listeners.add(listener)
  return () => listeners.delete(listener)
}
const snapshot = () => motion

/** Whether the question dock animates: only with its knob on, and never under reduced motion. */
export function useQuestionMotion() {
  return useSyncExternalStore(subscribe, snapshot, snapshot)
}

/** The same value for code that does not render, such as an event handler. */
export const questionMotion = () => motion
