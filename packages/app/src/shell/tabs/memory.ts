/** @jsxImportSource react */
type Entry = {
  value: unknown
  dispose: VoidFunction
}
export function createTabMemory() {
  const entries = new Map<string, Map<string, Entry>>()
  const remove = (key: string) => {
    const state = entries.get(key)
    if (!state) return
    for (const entry of state.values()) entry.dispose()
    entries.delete(key)
  }
  return {
    get<T>(key: string, name: string) {
      return entries.get(key)?.get(name)?.value as T | undefined
    },
    ensure<T>(key: string, name: string, init: () => T): T {
      const state = entries.get(key) ?? new Map<string, Entry>()
      if (!entries.has(key)) entries.set(key, state)
      const existing = state.get(name)
      if (existing) return existing.value as T
      // A cached value lives until the map drops it; nothing else owns its teardown.
      const entry: Entry = { value: init(), dispose: () => state.delete(name) }
      state.set(name, entry)
      return entry.value
    },
    remove,
    dispose() {
      for (const key of entries.keys()) remove(key)
    },
  }
}
