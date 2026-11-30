/** @jsxImportSource react */
import { useEffect } from "react"
import { MemoryRouter, useLocation, type MemoryRouterProps } from "react-router"
import { getLastActiveUrl, setLastActiveUrl } from "./route-storage"

/** A desktop window's router: it starts at the URL the window left and records every move back to storage. */
export function DesktopMemoryRouter(props: MemoryRouterProps & { windowID: string }) {
  return (
    <MemoryRouter initialEntries={[getLastActiveUrl(props.windowID)]}>
      {props.children}
      <RememberUrl windowID={props.windowID} />
    </MemoryRouter>
  )
}

function RememberUrl(props: { windowID: string }) {
  const location = useLocation()
  const url = `${location.pathname}${location.search}`
  useEffect(() => setLastActiveUrl(props.windowID, url), [props.windowID, url])
  return null
}
