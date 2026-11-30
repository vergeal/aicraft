/** @jsxImportSource react */
import { Icon } from "@aicraft/ui/icon"
import { useLanguage } from "@/runtime/i18n/language"
import { useWorkspaceLocation } from "@/workspaces/location"
import "./project.css"
export function ProjectFolderMissing() {
  const language = useLanguage()
  const location = useWorkspaceLocation()
  const missing = location().missing
  return (
    missing && (
      <div role="status" className="project-settings-folder-missing">
        <Icon name="warning" className="project-settings-folder-missing-icon" />
        <div className="project-settings-folder-missing-copy">
          <span className="project-settings-folder-missing-title">
            {language.t("project.settings.folderMissing.title")}
          </span>
          <bdi dir="ltr" className="project-settings-folder-missing-path">
            {missing.directory}
          </bdi>
          <span>{language.t("project.settings.folderMissing.description")}</span>
        </div>
      </div>
    )
  )
}
