/** @jsxImportSource react */
import { Component, type ErrorInfo, type ReactNode } from "react"

/**
 * Catches a render error from its subtree and renders `fallback` instead.
 *
 * React has no hook equivalent: catching a render throw is a class-component
 * lifecycle, so this is the one class in the client. `fallback` receives the
 * error and the component info React reported.
 *
 * The solid build shipped this from `@aicraft/ui/react`; it has no React
 * implementation there yet, so the plugin host carries its own until the UI
 * package provides one.
 */
export class ErrorBoundary extends Component<
  { children?: ReactNode; fallback: (error: unknown, info: ErrorInfo) => ReactNode },
  { error: { error: unknown; info: ErrorInfo } | undefined }
> {
  state: { error: { error: unknown; info: ErrorInfo } | undefined } = { error: undefined }

  static getDerivedStateFromError(error: unknown) {
    return { error: { error, info: { componentStack: "" } } }
  }

  componentDidCatch(error: unknown, info: ErrorInfo) {
    this.setState({ error: { error, info } })
  }

  render() {
    if (this.state.error) return this.props.fallback(this.state.error.error, this.state.error.info)
    return this.props.children
  }
}
