import { Button } from "@aicraft/ui/button"
import { useDialog } from "@aicraft/ui/context/dialog"
import { Dialog, DialogBody, DialogFooter, DialogHeader, DialogTitleGroup } from "@aicraft/ui/dialog"
import { Select } from "@aicraft/ui/select"
import { TextField } from "@aicraft/ui/text-field"
import { createEffect, createSignal, For, Show, type JSX } from "solid-js"
import { useLanguage } from "@/runtime/i18n/language"
import { usePlatform } from "@/runtime/platform/platform"
import { fullName, fileName, fileFolder } from "./format"
import { useWorkspace } from "./context"
import type { DialogState } from "./state"

function libraryIDOf(dialog: DialogState) {
  return "libraryID" in dialog ? dialog.libraryID : ""
}

function pathsOf(dialog: DialogState) {
  return "paths" in dialog ? dialog.paths : []
}

function pathOf(dialog: DialogState) {
  return "path" in dialog ? dialog.path : ""
}

/**
 * Every workspace dialog is the app's own dialog: same surface, header, footer, backdrop dismissal and focus trap.
 * The workspace only supplies the body and the two footer actions.
 */
function DialogShell(props: { title: string; children: JSX.Element; footer: JSX.Element }) {
  return (
    <Dialog>
      <DialogHeader>
        <DialogTitleGroup title={props.title} />
      </DialogHeader>
      <DialogBody class="kb-dialog-body">{props.children}</DialogBody>
      <DialogFooter>{props.footer}</DialogFooter>
    </Dialog>
  )
}

function Footer(props: {
  confirm: string
  onConfirm: () => void
  danger?: boolean
  disabled?: boolean
  cancel?: string
}) {
  const ws = useWorkspace()
  const language = useLanguage()

  return (
    <>
      <Button variant="neutral" type="button" autofocus={props.danger} onClick={() => ws.ui.closeDialog()}>
        {props.cancel ?? language.t("knowledge.workspace.dialog.cancel")}
      </Button>
      <Button
        variant={props.danger ? "danger" : "contrast"}
        type="button"
        disabled={props.disabled}
        onClick={props.onConfirm}
      >
        {props.confirm}
      </Button>
    </>
  )
}

export function WorkspaceDialog() {
  const ws = useWorkspace()
  const layer = useDialog()
  let shown: DialogState | undefined

  // The app's dialog stack owns the surface, the focus trap, Escape and the backdrop; the workspace only supplies the
  // body, and closing the dialog through either side clears the same state.
  createEffect(() => {
    const state = ws.ui.dialog()

    if (state === shown) return
    shown = state

    if (!state) return void layer.close()

    layer.show(
      () => <WorkspaceDialogBody state={state} />,
      () => {
        if (ws.ui.dialog() !== state) return
        ws.ui.closeDialog()
      },
    )
  })

  return null
}

function WorkspaceDialogBody(props: { state: DialogState }) {
  const state = () => props.state

  return (
    <>
      <Show when={state().type === "new-library"}>
        <NewLibrary />
      </Show>
      <Show when={state().type === "rename-library"}>
        <RenameLibrary libraryID={libraryIDOf(state())} />
      </Show>
      <Show when={state().type === "delete-library"}>
        <DeleteLibrary libraryID={libraryIDOf(state())} />
      </Show>
      <Show when={state().type === "settings"}>
        <LibrarySettings libraryID={libraryIDOf(state())} />
      </Show>
      <Show when={state().type === "new-folder"}>
        <NewFolder libraryID={libraryIDOf(state())} />
      </Show>
      <Show when={state().type === "move"}>
        <MoveFiles libraryID={libraryIDOf(state())} paths={pathsOf(state())} />
      </Show>
      <Show when={state().type === "rename-file"}>
        <RenameFile libraryID={libraryIDOf(state())} path={pathOf(state())} />
      </Show>
      <Show when={state().type === "confirm-delete"}>
        <ConfirmDelete libraryID={libraryIDOf(state())} paths={pathsOf(state())} />
      </Show>
      <Show when={state().type === "confirm-purge"}>
        <ConfirmPurge libraryID={libraryIDOf(state())} path={pathOf(state())} />
      </Show>
      <Show when={state().type === "confirm-empty-trash"}>
        <ConfirmEmptyTrash />
      </Show>
    </>
  )
}

function NewLibrary() {
  const ws = useWorkspace()
  const language = useLanguage()
  const [name, setName] = createSignal("")
  const [about, setAbout] = createSignal("")

  const create = () => {
    const trimmed = name().trim()

    if (!trimmed) return
    void ws.knowledge.libraries
      .create(trimmed, about().trim())
      .then((id) => {
        // No connection means the server never received the request, so say so instead of closing silently.
        if (!id) {
          ws.ui.notify(language.t("knowledge.create.unavailable"))
          return
        }
        ws.ui.closeDialog()
        ws.openLibrary(id)
        ws.ui.notify(language.t("knowledge.workspace.toast.libraryCreated", { name: trimmed }))
      })
      .catch((error) => {
        // The dialog stays open on failure: the name is still there to retry with.
        ws.ui.notify(
          language.t("knowledge.create.failed", {
            message: error instanceof Error ? error.message : String(error),
          }),
        )
      })
  }

  return (
    <DialogShell
      title={language.t("knowledge.new")}
      footer={
        <Footer confirm={language.t("knowledge.create")} disabled={!name().trim()} onConfirm={create} />
      }
    >
      <TextField
        label={language.t("knowledge.name.label")}
        placeholder={language.t("knowledge.name.placeholder")}
        value={name()}
        onInput={(event) => setName(event.currentTarget.value)}
        onKeyDown={(event: KeyboardEvent) => {
          if (event.key === "Enter") create()
        }}
      />
      <TextField
        multiline
        label={language.t("knowledge.new.about.label")}
        placeholder={language.t("knowledge.new.about.placeholder")}
        description={language.t("knowledge.new.about.hint")}
        value={about()}
        onInput={(event) => setAbout(event.currentTarget.value)}
      />
    </DialogShell>
  )
}

function RenameLibrary(props: { libraryID: string }) {
  const ws = useWorkspace()
  const language = useLanguage()
  const library = () => ws.knowledge.libraries.get(props.libraryID)
  const [name, setName] = createSignal(library()?.name ?? "")

  const save = () => {
    const trimmed = name().trim()

    if (!trimmed || !library()) return
    ws.knowledge.libraries.rename(props.libraryID, trimmed)
    ws.ui.closeDialog()
    ws.ui.notify(language.t("knowledge.workspace.toast.libraryRenamed", { name: trimmed }))
  }

  return (
    <DialogShell
      title={language.t("knowledge.workspace.dialog.renameLibrary")}
      footer={<Footer confirm={language.t("knowledge.workspace.dialog.save")} disabled={!name().trim()} onConfirm={save} />}
    >
      <TextField
        label={language.t("knowledge.name.label")}
        value={name()}
        onInput={(event) => setName(event.currentTarget.value)}
        onKeyDown={(event: KeyboardEvent) => {
          if (event.key === "Enter") save()
        }}
      />
    </DialogShell>
  )
}

function LibrarySettings(props: { libraryID: string }) {
  const ws = useWorkspace()
  const language = useLanguage()
  const platform = usePlatform()
  const library = () => ws.knowledge.libraries.get(props.libraryID)
  const [name, setName] = createSignal(library()?.name ?? "")

  const save = () => {
    const trimmed = name().trim()

    if (!trimmed || !library()) return
    ws.knowledge.libraries.rename(props.libraryID, trimmed)
    ws.ui.closeDialog()
    ws.ui.notify(language.t("knowledge.workspace.toast.libraryRenamed", { name: trimmed }))
  }

  return (
    <DialogShell
      title={language.t("knowledge.workspace.dialog.settings")}
      footer={<Footer confirm={language.t("knowledge.workspace.dialog.save")} disabled={!name().trim()} onConfirm={save} />}
    >
      <Show when={library()}>
        {(current) => (
          <>
            <TextField
              label={language.t("knowledge.name.label")}
              value={name()}
              onInput={(event) => setName(event.currentTarget.value)}
            />
            <div class="dialog-row">
              <span>{language.t("knowledge.workspace.dialog.favorite")}</span>
              <Button
                variant="neutral"
                size="small"
                type="button"
                aria-pressed={Boolean(current().favorite)}
                onClick={() => ws.knowledge.libraries.setFavorite(current().id, !current().favorite)}
              >
                {language.t(
                  current().favorite ? "knowledge.workspace.menu.unfavorite" : "knowledge.workspace.menu.favorite",
                )}
              </Button>
            </div>
            <div class="dialog-row">
              <span>{language.t("knowledge.workspace.dialog.documents")}</span>
              <span>{current().files.filter((file) => !file.deletedAt).length}</span>
            </div>
            <div class="dialog-row">
              <span>{language.t("knowledge.workspace.dialog.sources")}</span>
              <span class="dialog-paths">
                <For each={current().sources}>{(source) => <span>{source}</span>}</For>
              </span>
            </div>
            <p class="dialog-hint">
              {language.t("knowledge.workspace.dialog.indexNote", {
                state: platform.platform === "desktop" ? language.t("knowledge.workspace.dialog.local") : "—",
              })}
            </p>
          </>
        )}
      </Show>
    </DialogShell>
  )
}

function DeleteLibrary(props: { libraryID: string }) {
  const ws = useWorkspace()
  const language = useLanguage()
  const library = () => ws.knowledge.libraries.get(props.libraryID)

  const remove = async () => {
    const current = library()

    if (!current) return
    ws.ui.closeDialog()

    await ws.data.removeLibrary(current.id).catch(() => undefined)
    ws.knowledge.libraries.remove(current.id)
    ws.ui.go("libraries")
    ws.ui.notify(language.t("knowledge.workspace.toast.libraryDeleted", { name: current.name }))
  }

  return (
    <DialogShell
      title={language.t("knowledge.delete")}
      footer={
        <Footer
          confirm={language.t("knowledge.delete")}
          danger
          onConfirm={() => void remove()}
        />
      }
    >
      <p class="dialog-copy">
        {language.t("knowledge.delete.confirm", { name: library()?.name ?? "" })}
      </p>
    </DialogShell>
  )
}

function NewFolder(props: { libraryID: string }) {
  const ws = useWorkspace()
  const language = useLanguage()
  const [name, setName] = createSignal("")

  const create = () => {
    const trimmed = name().trim()

    if (!trimmed) return
    ws.knowledge.libraries.addFolder(props.libraryID, trimmed)
    ws.ui.setStore("folder", trimmed)
    ws.ui.closeDialog()
    ws.ui.notify(language.t("knowledge.workspace.toast.folderCreated", { name: trimmed }))
  }

  return (
    <DialogShell
      title={language.t("knowledge.workspace.dialog.newFolder")}
      footer={<Footer confirm={language.t("knowledge.create")} disabled={!name().trim()} onConfirm={create} />}
    >
      <TextField
        label={language.t("knowledge.workspace.dialog.folderName")}
        placeholder={language.t("knowledge.workspace.dialog.folderPlaceholder")}
        value={name()}
        onInput={(event) => setName(event.currentTarget.value)}
        onKeyDown={(event: KeyboardEvent) => {
          if (event.key === "Enter") create()
        }}
      />
    </DialogShell>
  )
}

function MoveFiles(props: { libraryID: string; paths: string[] }) {
  const ws = useWorkspace()
  const language = useLanguage()
  const library = () => ws.knowledge.libraries.get(props.libraryID)
  const folders = () => library()?.folders ?? []
  const [target, setTarget] = createSignal("")
  const [fresh, setFresh] = createSignal("")

  const move = () => {
    const folder = fresh().trim() || target()

    if (folder) ws.knowledge.libraries.addFolder(props.libraryID, folder)
    ws.knowledge.libraries.patchFiles(props.libraryID, props.paths, { folder: folder || undefined })
    ws.ui.closeDialog()
    ws.ui.clearSelection()
    ws.ui.notify(language.t("knowledge.workspace.toast.moved", { count: props.paths.length }))
  }

  return (
    <DialogShell
      title={language.t("knowledge.workspace.dialog.move")}
      footer={<Footer confirm={language.t("knowledge.workspace.dialog.moveAction")} onConfirm={move} />}
    >
      <p class="dialog-copy">
        {language.t("knowledge.workspace.dialog.moveCopy", { count: props.paths.length })}
      </p>
      <div class="kb-field">
        <span class="kb-field-label">{language.t("knowledge.workspace.dialog.targetFolder")}</span>
        <Select
          appearance="base"
          options={["", ...folders()]}
          current={target()}
          value={(folder) => folder}
          label={(folder) => folder || language.t("knowledge.workspace.dialog.root")}
          onSelect={(folder) => setTarget(folder ?? "")}
        />
      </div>
      <TextField
        label={language.t("knowledge.workspace.dialog.orNewFolder")}
        placeholder={language.t("knowledge.workspace.dialog.folderPlaceholder")}
        value={fresh()}
        onInput={(event) => setFresh(event.currentTarget.value)}
      />
    </DialogShell>
  )
}

function RenameFile(props: { libraryID: string; path: string }) {
  const ws = useWorkspace()
  const language = useLanguage()

  const file = () =>
    ws.knowledge.libraries.get(props.libraryID)?.files.find((entry) => entry.path === props.path)

  const [name, setName] = createSignal(file() ? fileName(file()!) : "")

  const save = () => {
    const entry = file()
    const trimmed = name().trim()

    if (!entry || !trimmed) return
    const original = fullName(entry)
    const dot = original.lastIndexOf(".")
    const ext = dot > 0 ? original.slice(dot) : ""
    const label = ext && !trimmed.endsWith(ext) ? `${trimmed}${ext}` : trimmed

    ws.knowledge.libraries.patchFile(props.libraryID, props.path, { label })
    ws.ui.closeDialog()
    ws.ui.notify(language.t("knowledge.workspace.toast.renamed", { name: trimmed }))
  }

  return (
    <DialogShell
      title={language.t("knowledge.workspace.dialog.renameFile")}
      footer={<Footer confirm={language.t("knowledge.workspace.dialog.save")} disabled={!name().trim()} onConfirm={save} />}
    >
      <TextField
        label={language.t("knowledge.name.label")}
        value={name()}
        onInput={(event) => setName(event.currentTarget.value)}
        onKeyDown={(event: KeyboardEvent) => {
          if (event.key === "Enter") save()
        }}
      />
      <p class="dialog-hint">
        {language.t("knowledge.workspace.dialog.renameHint", { folder: fileFolder(file()!) || "—" })}
      </p>
    </DialogShell>
  )
}

function ConfirmDelete(props: { libraryID: string; paths: string[] }) {
  const ws = useWorkspace()
  const language = useLanguage()

  const confirm = () => {
    ws.knowledge.libraries.trashFiles(props.libraryID, props.paths)
    ws.ui.closeDialog()
    ws.ui.clearSelection()
    ws.ui.notify(language.t("knowledge.workspace.toast.trashed", { count: props.paths.length }))
  }

  return (
    <DialogShell
      title={language.t("knowledge.workspace.dialog.deleteTitle", { count: props.paths.length })}
      footer={<Footer confirm={language.t("knowledge.workspace.dialog.deleteAction")} danger onConfirm={confirm} />}
    >
      <p class="dialog-copy">
        {language.t("knowledge.workspace.dialog.deleteCopy", { count: props.paths.length })}
      </p>
    </DialogShell>
  )
}

function ConfirmPurge(props: { libraryID: string; path: string }) {
  const ws = useWorkspace()
  const language = useLanguage()

  const confirm = () => {
    void ws.data.removeDocuments(props.libraryID, [props.path]).then(() => {
      ws.knowledge.libraries.removeFiles(props.libraryID, [props.path])
      ws.ui.closeDialog()
      ws.ui.notify(language.t("knowledge.workspace.toast.purged"))
    })
  }

  return (
    <DialogShell
      title={language.t("knowledge.workspace.dialog.purgeTitle")}
      footer={
        <Footer confirm={language.t("knowledge.workspace.dialog.purgeAction")} danger onConfirm={confirm} />
      }
    >
      <p class="dialog-copy">{language.t("knowledge.workspace.dialog.purgeCopy")}</p>
    </DialogShell>
  )
}

function ConfirmEmptyTrash() {
  const ws = useWorkspace()
  const language = useLanguage()

  const confirm = async () => {
    for (const library of ws.knowledge.libraries.libraries()) {
      const paths = library.files.filter((file) => file.deletedAt).map((file) => file.path)

      if (!paths.length) continue
      await ws.data.removeDocuments(library.id, paths).catch(() => undefined)
      ws.knowledge.libraries.removeFiles(library.id, paths)
    }

    ws.ui.closeDialog()
    ws.ui.notify(language.t("knowledge.workspace.toast.trashEmptied"))
  }

  return (
    <DialogShell
      title={language.t("knowledge.workspace.dialog.emptyTrashTitle")}
      footer={<Footer confirm={language.t("knowledge.workspace.dialog.emptyTrashAction")} danger onConfirm={() => void confirm()} />}
    >
      <p class="dialog-copy">{language.t("knowledge.workspace.dialog.emptyTrashCopy")}</p>
    </DialogShell>
  )
}
