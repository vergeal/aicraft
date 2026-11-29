/** @jsxImportSource react */
import { ElementType, createElement } from "react"
import { ErrorBoundary } from "@aicraft/ui/react"
function fn(value: unknown): value is ElementType {
  return typeof value === "function"
}
function pick(mod: Record<string, unknown>, name?: string) {
  if (name && fn(mod[name])) return mod[name]
  if (fn(mod.default)) return mod.default
  const preferred = Object.keys(mod)
    .filter((key) => key[0] && key[0] === key[0].toUpperCase())
    .find((key) => fn(mod[key]))
  if (preferred) return mod[preferred]
  const first = Object.keys(mod).find((key) => fn(mod[key]))
  if (first) return mod[first]
  return () => (
    <div data-component="storybook-missing">
      <div>Missing component export.</div>
      <div style={{ opacity: 0.7, fontSize: 12 }}>Exports: {Object.keys(mod).join(", ") || "(none)"}</div>
    </div>
  )
}
export function create(input: {
  title: string
  mod: Record<string, unknown>
  name?: string
  args?: Record<string, unknown>
}) {
  const component = pick(input.mod, input.name)
  const Component = component as ElementType
  return {
    meta: {
      title: input.title,
      component: Component,
    },
    Basic: {
      args: input.args ?? {},
      render: (args: Record<string, unknown>) => (
        <ErrorBoundary
          fallback={(error) => (
            <pre data-component="storybook-error" style={{ whiteSpace: "pre-wrap" }}>
              {String(error)}
            </pre>
          )}
        >
          {createElement(Component, args)}
        </ErrorBoundary>
      ),
    },
  }
}
