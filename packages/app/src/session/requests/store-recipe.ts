/**
 * Applies a Solid-style store recipe to a plain object and returns the next value.
 *
 * Solid's store treated `d.field = value` as an in-place write and `d.field = (current) => next` as a functional
 * update. React state has to be replaced, so the recipe runs against a shallow copy in which a field assigned a
 * function receives its previous value and stores the result.
 */
export function applyRecipe<T extends object>(current: T, recipe: (draft: T) => void): T {
  const next = { ...current } as Record<string, unknown>
  const write = (key: string, value: unknown) => {
    const previous = next[key]
    next[key] = typeof value === "function" ? (value as (value: unknown) => unknown)(previous) : value
  }
  const draft = new Proxy(next, {
    set(_target, key, value) {
      write(String(key), value)
      return true
    },
    get(_target, key) {
      return next[String(key)]
    },
  })
  recipe(draft as T)
  return next as T
}
