/**
 * A typed event bus, keyed by event name.
 *
 * The event stream used `createGlobalEmitter` from `@solid-primitives/event-bus`,
 * which the migration removed. This is the part of it the app uses: `on` returns a
 * detach, `listen` receives every event, `emit` delivers one, and `clear` drops
 * every listener (the stream's owner runs it on teardown).
 *
 * A handler that throws does not stop the others: the failure is reported and the
 * remaining listeners still run, which is what a lost subscriber must not break.
 */
export type Emitter<Events extends Record<string, unknown>> = {
  on<Name extends keyof Events>(name: Name, handler: (event: Events[Name]) => void): () => void
  listen(handler: (event: Events[keyof Events]) => void): () => void
  emit<Name extends keyof Events>(name: Name, event: Events[Name]): void
  clear(): void
}

export function createEmitter<Events extends Record<string, unknown>>(): Emitter<Events> {
  const byName = new Map<keyof Events, Set<(event: never) => void>>()
  const all = new Set<(event: Events[keyof Events]) => void>()

  const add = <Name extends keyof Events>(name: Name, handler: (event: Events[Name]) => void) => {
    const set = byName.get(name) ?? new Set()
    byName.set(name, set)
    set.add(handler as (event: never) => void)
    return () => {
      set.delete(handler as (event: never) => void)
      if (set.size === 0) byName.delete(name)
    }
  }

  return {
    on: add,
    listen(handler) {
      all.add(handler)
      return () => {
        all.delete(handler)
      }
    },
    emit(name, event) {
      byName.get(name)?.forEach((handler) => {
        try {
          ;(handler as (event: Events[typeof name]) => void)(event)
        } catch (cause) {
          console.error("[events]", cause)
        }
      })
      all.forEach((handler) => {
        try {
          handler(event)
        } catch (cause) {
          console.error("[events]", cause)
        }
      })
    },
    clear() {
      byName.clear()
      all.clear()
    },
  }
}
