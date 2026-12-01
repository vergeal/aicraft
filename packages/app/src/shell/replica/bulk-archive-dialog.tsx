/** @jsxImportSource react */

import { createStore } from "@aicraft/ui/state"
import { useStoreOnce } from "@aicraft/ui/state/react"
import { liveStore } from "@/runtime/persistence/live-store"
import { createSetStore } from "@/runtime/persistence/set-store"
import { Button } from "@aicraft/ui/button"
import { Checkbox } from "@aicraft/ui/checkbox"
import { useDialog } from "@aicraft/ui/context/dialog"
import { Dialog, DialogBody, DialogFooter, DialogHeader, DialogTitleGroup } from "@aicraft/ui/dialog"
import { MenuScroll } from "@aicraft/ui/menu-scroll"
import { displayName } from "@aicraft/ui/project-avatar"
import { useLanguage } from "@/runtime/i18n/language"
import { sessionLabel } from "@/session/title"
import { inboxArchived, type InboxEntry } from "@/shell/titlebar/inbox-model"
import { StatusMark } from "./session-status-mark"
import "./bulk-archive-dialog.css"

/** One project folder in the picker: the sessions that sit under it, keyed the way the sidebar groups them. */
type BulkArchiveGroup = {
  key: string
  name: string
  entries: InboxEntry[]
}

/**
 * The bulk-archive picker: every unarchived session across the visible servers, grouped by project, with a checkbox
 * per row and a per-project toggle that reads as indeterminate when a folder is half picked. The confirm button
 * names the count, and the archiving itself is left to the caller's one-row archive path so the sidebar's optimistic
 * moves and tab cleanups stay in one place.
 */
export function BulkArchiveDialog(props: { entries: InboxEntry[]; onConfirm: (selected: InboxEntry[]) => void }) {
  const language = useLanguage()
  const dialog = useDialog()

  // The caller hands in a snapshot, so the picker's data is computed once at open: an activity tick or a live
  // archive never re-sorts the list or rebuilds the rows under the pointer.
  const candidates = props.entries.filter((entry) => !inboxArchived(entry))
  const groups: BulkArchiveGroup[] = []
  const byKey = new Map<string, BulkArchiveGroup>()

  for (const entry of candidates) {
    const project = entry.ctx.projects.forSession(entry.session)
    const directory = project?.worktree ?? entry.session.location.directory
    const key = `${entry.server}\0${project?.id ?? directory}`
    const existing = byKey.get(key)

    if (existing) {
      existing.entries.push(entry)
      continue
    }

    const name = project
      ? displayName(project)
      : directory
          .replace(/[\\/]+$/, "")
          .split(/[\\/]/)
          .pop() || key

    const group = {
      key,
      name,
      entries: [entry],
    }

    byKey.set(key, group)
    groups.push(group)
  }

  const pickedStore = useStoreOnce(() => createStore<Record<string, boolean>>({}))
  const picked = liveStore(pickedStore)
  const setPicked = createSetStore(pickedStore)
  const setMany = (list: InboxEntry[], value: boolean) => list.forEach((entry) => setPicked(entry.key, value))
  const selected = candidates.filter((entry) => picked[entry.key])

  // One read of a folder's ticks drives its header checkbox.
  const tickState = (list: InboxEntry[]) => {
    const on = list.filter((entry) => picked[entry.key]).length

    return {
      checked: list.length > 0 && on === list.length,
      indeterminate: on > 0 && on < list.length,
    }
  }

  const confirm = () => {
    const chosen = selected

    if (chosen.length === 0) return
    dialog.close()
    props.onConfirm(chosen)
  }

  return (
    <Dialog fit>
      <DialogHeader hideClose>
        <DialogTitleGroup
          title={language.t("replica.bulkArchive.title")}
          description={language.t("replica.bulkArchive.description")}
        />
      </DialogHeader>
      <DialogBody flush>
        {candidates.length > 0 ? (
          <MenuScroll className="bulk-archive-list">
            {groups.map((group) => (
              <div className="bulk-archive-group">
                <Checkbox
                  appearance="compact"
                  className="bulk-archive-row bulk-archive-group-head"
                  checked={
                    tickState(group.entries).indeterminate ? "indeterminate" : tickState(group.entries).checked
                  }
                  onCheckedChange={(value) => setMany(group.entries, value === true)}
                >
                  <span className="bulk-archive-name">{group.name}</span>
                  <span className="bulk-archive-count">{group.entries.length}</span>
                </Checkbox>
                <div className="bulk-archive-sessions">
                  {group.entries.map((entry) => (
                    <Checkbox
                      appearance="compact"
                      className="bulk-archive-row"
                      checked={picked[entry.key] === true}
                      onCheckedChange={(value) => setPicked(entry.key, value === true)}
                    >
                      <span className="bulk-archive-name">{sessionLabel(entry.session, language.t)}</span>
                      <StatusMark status={entry.status} />
                    </Checkbox>
                  ))}
                </div>
              </div>
            ))}
          </MenuScroll>
        ) : (
          <p className="bulk-archive-empty">{language.t("replica.bulkArchive.empty")}</p>
        )}
      </DialogBody>
      <DialogFooter>
        <Button variant="neutral" autoFocus onClick={() => dialog.close()}>
          {language.t("common.cancel")}
        </Button>
        <Button disabled={selected.length === 0} onClick={confirm}>
          {language.plural("replica.bulkArchive.confirm", selected.length)}
        </Button>
      </DialogFooter>
    </Dialog>
  )
}
