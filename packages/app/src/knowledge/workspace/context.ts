/** @jsxImportSource react */
import { createSimpleContext } from "@aicraft/ui/context"
import { useRef } from "react"
import { useKnowledge } from "../context"
import { createWorkspaceData } from "./data"
import { createWorkspaceState } from "./state"

/**
 * One workspace for the knowledge destination: the sidebar, every view and the overlays read the same
 * navigation state and the same knowledge store the rest of the app uses.
 */
export const { use: useWorkspace, provider: WorkspaceProvider } = createSimpleContext({
  name: "Workspace",
  gate: false,
  init: () => {
    const knowledge = useKnowledge()
    // Both hold view and data state for the workspace; rebuilt per render they forgot the open document and the
    // loaded library data every time.
    const owned = useRef<{
      ui: ReturnType<typeof createWorkspaceState>
      data: ReturnType<typeof createWorkspaceData>
    } | undefined>(undefined)
    if (!owned.current) owned.current = { ui: createWorkspaceState(), data: createWorkspaceData(knowledge) }
    const { ui, data } = owned.current

    /** Every visible document across libraries, which the collections and the home page read. */
    // Derived every render: the libraries load after the first one, and a frozen copy kept the empty list.
    const documents = knowledge.libraries.libraries().flatMap((library) =>
      library.files
        .filter((file) => !file.deletedAt)
        .map((file) => ({
          library,
          file,
        })),
    )
    const openDocument = (libraryID: string, path: string) => {
      const library = knowledge.libraries.get(libraryID)
      const file = library?.files.find((entry) => entry.path === path)
      if (!library || !file) return
      knowledge.libraries.markFileOpened(libraryID, path)
      knowledge.libraries.markOpened(libraryID)
      void knowledge.openFile(library, file)
      ui.openDoc(libraryID, path)
    }
    const openLibrary = (libraryID: string) => {
      const library = knowledge.libraries.get(libraryID)
      if (!library) return
      knowledge.libraries.markOpened(libraryID)
      knowledge.openLibrary(library)
      ui.openLibrary(libraryID)
    }
    return {
      knowledge,
      ui,
      data,
      documents,
      openDocument,
      openLibrary,
    }
  },
})
