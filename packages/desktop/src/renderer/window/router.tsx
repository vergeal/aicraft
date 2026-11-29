/** @jsxImportSource react */
import { MemoryRouter } from "react-router"
import { createMemoryHistory } from "@aicraft/ui/react"
import { getLastActiveUrl, setLastActiveUrl } from "./route-storage"
export function DesktopMemoryRouter(
  props: BaseRouterProps & {
    windowID: string
  },
) {
  const history = createMemoryHistory()
  const initialUrl = getLastActiveUrl(props.windowID)
  if (initialUrl !== "/")
    history.set({
      value: initialUrl,
      replace: true,
      scroll: false,
    })
  useEffect(() => {
    return history.listen((value) => setLastActiveUrl(props.windowID, value))
  }, [])
  return <MemoryRouter {...props} history={history} />
}
