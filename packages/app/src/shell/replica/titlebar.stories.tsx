/** @jsxImportSource react */
import { MemoryRouter, Route, useLocation, useNavigate } from "react-router"
import { Routes } from "react-router"
import { DialogStoryRuntime } from "@/components-lab/dialog-story-runtime"
import { SettingsSurfaceProvider } from "@/settings/surface"
import { LayoutProvider } from "@/shell/state/layout"
import { ReplicaTitleBar } from "./titlebar"
function TitlebarStory() {
  const location = useLocation()
  const navigate = useNavigate()
  return (
    <div className="flex h-full min-h-[120px] w-full flex-col overflow-hidden bg-[var(--color-background-base)]">
      <div data-testid="story-location">{`${location.pathname}${location.search}${location.hash}`}</div>
      <div className="flex gap-1">
        <button type="button" data-testid="story-goto-inbox" onClick={() => navigate("/inbox")}>
          inbox
        </button>
        <button
          type="button"
          data-testid="story-goto-scheduled"
          onClick={() => navigate("/scheduled?filter=active#today")}
        >
          scheduled
        </button>
      </div>
      <ReplicaTitleBar sidebarOpen width={280} />
    </div>
  )
}
function Story(props: { start?: string }) {
  return (
    <DialogStoryRuntime>
      <MemoryRouter initialEntries={[props.start ?? "/"]}>
        <LayoutProvider>
          <SettingsSurfaceProvider>
            <Routes>
              <Route path="*" element={<TitlebarStory />} />
            </Routes>
          </SettingsSurfaceProvider>
        </LayoutProvider>
      </MemoryRouter>
    </DialogStoryRuntime>
  )
}
export default {
  title: "App/Replica Titlebar",
  id: "app-replica-titlebar",
  parameters: {
    layout: "fullscreen",
  },
}
export const Default = {
  render: () => <Story />,
}
export const DeepLink = {
  render: () => <Story start="/server/srv_1/session/ses_1" />,
}
