/** @jsxImportSource react */
import { useEffect, useState } from "react"

const MINUTE = 60_000
const HOUR = 60 * MINUTE
const DAY = 24 * HOUR

export function relativeTime(created: number, now: number) {
  const elapsed = Math.max(0, now - created)
  if (elapsed < MINUTE)
    return {
      unit: "now",
    } as const
  if (elapsed < HOUR)
    return {
      unit: "minute",
      count: Math.floor(elapsed / MINUTE),
    } as const
  if (elapsed < DAY)
    return {
      unit: "hour",
      count: Math.floor(elapsed / HOUR),
    } as const
  if (elapsed < 7 * DAY)
    return {
      unit: "day",
      count: Math.floor(elapsed / DAY),
    } as const
  return {
    unit: "date",
  } as const
}

// One shared clock for every relative timestamp on screen, so the timestamps tick together instead of each starting
// its own interval. `listeners` holds one notifier per mounted consumer, and the interval only runs while there is one.
const listeners = new Set<(now: number) => void>()
let timer: ReturnType<typeof setInterval> | undefined
let current = Date.now()

function subscribe(listener: (now: number) => void) {
  listeners.add(listener)
  if (listeners.size === 1) {
    current = Date.now()
    timer = setInterval(() => {
      current = Date.now()
      for (const notify of listeners) notify(current)
    }, 30_000)
  }
  return () => {
    listeners.delete(listener)
    if (listeners.size > 0) return
    clearInterval(timer)
    timer = undefined
  }
}

/** The shared clock's current time; re-renders the caller every 30s while it is mounted. */
export function useNow() {
  const [now, setNow] = useState(current)
  useEffect(() => {
    setNow(current)
    return subscribe(setNow)
  }, [])
  return now
}
