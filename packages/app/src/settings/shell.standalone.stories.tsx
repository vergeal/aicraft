/** @jsxImportSource react */
import { MemoryRouter, Route, Routes } from "react-router"
import { DialogStoryRuntime } from "@/components-lab/dialog-story-runtime"
import { SettingsScreen } from "@/settings/shell"
import { SettingsSurfaceProvider, type SettingsRootTab } from "@/settings/surface"
import { LayoutProvider } from "@/shell/state/layout"
function SettingsStory(props: { tab: SettingsRootTab; fonts?: readonly string[] }) {
  return (
    <DialogStoryRuntime fonts={props.fonts}>
      <div className="flex h-full min-h-[640px] w-full flex-col overflow-hidden bg-v2-background-bg-base">
        <MemoryRouter initialEntries={[`/settings?tab=${props.tab}`]}>
          <LayoutProvider>
            <SettingsSurfaceProvider>
              <Routes>
                <Route path="*" element={<SettingsScreen />} />
              </Routes>
            </SettingsSurfaceProvider>
          </LayoutProvider>
        </MemoryRouter>
      </div>
    </DialogStoryRuntime>
  )
}
export default {
  title: "App/Dialogs/Settings",
  id: "app-dialog-settings",
  parameters: {
    layout: "fullscreen",
  },
}
export const Preferences = {
  render: () => <SettingsStory tab="general" />,
}
export const Providers = {
  render: () => <SettingsStory tab="providers" />,
}
export const Models = {
  render: () => <SettingsStory tab="models" />,
}

// A desktop install enumerates the machine's families; the story keeps a stable list so the picker's
// filtering, ordering and previews stay inspectable without depending on the machine's fonts.
const storyFonts = ["Inter", "Menlo", "Consolas", "Arial", "Georgia", "Courier New"]
export const Appearance = {
  render: () => <SettingsStory tab="appearance" fonts={storyFonts} />,
}
