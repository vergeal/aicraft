/** @jsxImportSource react */
import type { Entry } from "@aicraft/aix/gui/host"
import { BUILTINS_UPDATED } from "./builtins"
import { useEffect } from "react"
import { usePluginHost } from "./host"

/** Development only: reloads the built-in plugins whose renderer code or English copy changed. */
export default function PluginHotReload() {
  const host = usePluginHost()
  useEffect(() => {
    const onUpdated = (event: Event) => {
      if (!(event instanceof CustomEvent)) return
      const next: readonly Entry[] = event.detail
      next.forEach((definition) => {
        const current = host.definitions().find((item) => item.id === definition.id)
        if (!current || host.status(definition.id) === "disabled") return
        void changed(current, definition).then((value) => {
          if (value) host.reload(definition.id, definition)
        })
      })
    }
    window.addEventListener(BUILTINS_UPDATED, onUpdated)
    return () => window.removeEventListener(BUILTINS_UPDATED, onUpdated)
  }, [host])
  return null
}

// Unchanged modules keep their URL, so importing them again returns the same module.
async function changed(current: Entry, next: Entry) {
  if (current.i18n?.en !== next.i18n?.en) return true
  if (!current.windowEntry || !next.windowEntry) return current.windowEntry !== next.windowEntry
  const [before, after] = await Promise.all([current.windowEntry().catch(() => undefined), next.windowEntry()])
  return before?.default !== after.default
}
