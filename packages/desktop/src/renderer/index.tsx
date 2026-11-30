/** @jsxImportSource react */
// @refresh reload
import "./diagnostics"
import "./styles.css"
import { createRoot } from "react-dom/client"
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
createRoot(root).render(<DesktopApp api={api} version={version} />)
void initializeSentry(version)
