/** @jsxImportSource react */
import type { FormInfo } from "@aicraft/client/promise"
import { useSettings } from "@/settings/model"
import { SessionQuestionDockClassic } from "./session-question-dock-classic"
import { SessionQuestionDockExperimental } from "./session-question-dock-experimental"
export function SessionQuestionDock(props: { request: FormInfo; onSubmit: () => void }) {
  const settings = useSettings()
  return settings.general.newQuestionUI() ? (
    <SessionQuestionDockExperimental {...props} />
  ) : (
    <SessionQuestionDockClassic {...props} />
  )
}
