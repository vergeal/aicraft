/** @jsxImportSource react */
// @refresh reload
import { render } from "@aicraft/ui/react"
import { api } from "./api"
import { DesktopApp } from "./desktop-app"
import { startDesktopMenu } from "./platform/menu"
import { startDeepLinks } from "./startup/deep-links"
import { requireRendererRoot } from "./startup/root"
import { desktopVersion, initializeSentry } from "./startup/sentry"
const root = requireRendererRoot()
const version = desktopVersion()
startDesktopMenu(api)
startDeepLinks(api)
render(() => <DesktopApp api={api} version={version} />, root)
void initializeSentry(version)
