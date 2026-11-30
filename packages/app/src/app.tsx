/** @jsxImportSource react */
import "@/index.css"
import { VoiceProvider } from "@/voice/context"
import { VoiceOverlay } from "@/voice/composer"
import { DialogProvider } from "@aicraft/ui/context/dialog"
import { FileComponentProvider } from "@aicraft/ui/context/file"
import { Font } from "@aicraft/ui/font"
import { ThemeProvider } from "@aicraft/ui/theme/context"
import * as TooltipPrimitive from "@radix-ui/react-tooltip"
import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { Component as ReactComponent, useEffect, createElement, type ComponentType as ReactComponentType, type ReactNode } from "react"
import { ParentProps } from "@aicraft/ui/react"
import { CommandProvider } from "@/shell/commands/command"
import { DesktopCommands } from "@/shell/commands/desktop"
import { GlobalProvider } from "@/runtime/server/runtime"
import { LanguageProvider, UiI18nBridge, type Locale } from "@/runtime/i18n/language"
import { ServerConnection, ServersProvider } from "@/runtime/server/registry"
import { SettingsProvider } from "@/settings/model"
import { TabsProvider } from "@/shell/tabs/tabs"
import { ErrorPage } from "@/shell/errors/error"
import { AppRoutes } from "@/shell/routes/routes"
import { BrowserRouter } from "react-router"
import { File, preloadRoute } from "@/shell/routes/preload"
import { PluginRoot } from "@/runtime/plugin/root"
export { preloadRoute }
/**
 * Catches a render error and shows the error page.
 *
 * Solid's `ErrorBoundary` took a `fallback` callback; React's is a class with
 * `componentDidCatch`, so the callback shape is preserved by the props here.
 * The reporter is fire-and-forget: a failure to report must not replace the
 * page the user is already looking at.
 */
class ErrorBoundary extends ReactComponent<{ fallback: (error: unknown) => ReactNode; children?: ReactNode }, { error?: unknown }> {
  state: { error?: unknown } = {}

  static getDerivedStateFromError(error: unknown) {
    return { error }
  }

  componentDidCatch(error: unknown, info: { componentStack?: string | null }) {
    console.error("[DIAG-BOUNDARY]", error instanceof Error ? error.message : String(error), info?.componentStack ?? "")
    void import("@sentry/react").then(({ captureException }) => captureException(error))
  }

  render() {
    return this.state.error === undefined ? this.props.children : this.props.fallback(this.state.error)
  }
}

function QueryProvider(props: ParentProps) {
  const client = new QueryClient({
    defaultOptions: {
      queries: {
        refetchOnReconnect: false,
        refetchOnWindowFocus: false,
        refetchOnMount: false,
      },
    },
  })
  return <QueryClientProvider client={client}>{props.children}</QueryClientProvider>
}
function BodyTypography() {
  useEffect(() => {
    if (typeof document === "undefined") return
    document.body.classList.remove("text-12-regular", "text-[15px]")
    document.body.classList.add(
      "font-(family-name:--font-family-text)",
      "text-(length:--font-size-base)",
      "font-[400]",
      "leading-[var(--line-height-base)]",
    )
  }, [])
  return null
}
export function AppBaseProviders(
  props: ParentProps<{
    locale?: Locale
    onNativeTranslations?: Parameters<typeof LanguageProvider>[0]["onNativeTranslations"]
    onThemeApplied?: (mode: "light" | "dark", scheme: "system" | "light" | "dark") => void
  }>,
) {
  return (
    <>
      <Font />
      {/* Radix's tooltip needs a provider above every trigger; the Solid build got that from Kobalte for free. */}
      <TooltipPrimitive.Provider delayDuration={400}>
        <ThemeProvider onThemeApplied={(mode, scheme) => props.onThemeApplied?.(mode, scheme)}>
        <LanguageProvider locale={props.locale} onNativeTranslations={props.onNativeTranslations}>
          <UiI18nBridge>
            <ErrorBoundary fallback={(error) => <ErrorPage error={error as never} />}>
              <QueryProvider>
                <DialogProvider>
                  <PluginRoot>
                    <FileComponentProvider component={File}>{props.children}</FileComponentProvider>
                  </PluginRoot>
                </DialogProvider>
              </QueryProvider>
            </ErrorBoundary>
          </UiI18nBridge>
        </LanguageProvider>
        </ThemeProvider>
      </TooltipPrimitive.Provider>
    </>
  )
}
export function AppInterface(props: {
  children?: ReactNode
  canonicalLocalServer?: ServerConnection.Key
  servers?: Array<ServerConnection.Any>
  /** Swapped for a `MemoryRouter` in stories and tests. */
  router?: ReactComponentType<{ children?: ReactNode }>
}) {
  return (
    <ServersProvider canonicalLocalServer={props.canonicalLocalServer} servers={props.servers}>
      <SettingsProvider>
        {createElement(
          props.router ?? BrowserRouter,
          null,
          <ShellLayout app={props.children}>
            <AppRoutes />
          </ShellLayout>,
        )}
      </SettingsProvider>
    </ServersProvider>
  )
}

/**
 * The visual layout, above the router's routes so it stays mounted across route changes. Draft and session routes
 * override only their server-bound data providers beneath it.
 *
 * Module scope, not a component declared in a body: a nested declaration gets a new identity on every render, which
 * remounted the whole route tree and dropped what it held.
 */
function ShellLayout(props: ParentProps<{ app?: ReactNode }>) {
  return (
    <TabsProvider>
      <GlobalProvider>
        <BodyTypography />
        <CommandProvider>
          <DesktopCommands />
          <VoiceProvider>
            {props.app}
            {props.children}
            <VoiceOverlay />
          </VoiceProvider>
        </CommandProvider>
      </GlobalProvider>
    </TabsProvider>
  )
}
