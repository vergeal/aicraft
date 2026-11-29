/** @jsxImportSource react */
import { Menu } from "@aicraft/ui/menu"
import { DiffChanges } from "@aicraft/ui/diff-changes"
import { Icon } from "@aicraft/ui/icon"
import { useMemo, useEffect } from "react"
import { useKeyed, usePlugin, type MountedSession, type SessionScreen } from "@aicraft/aix/gui"
import { Changes } from "@aicraft/aix/gui/review"
import type Details from "./index"
export default function SessionLocationMenu(props: { session: MountedSession; screen: SessionScreen; shown: boolean }) {
  const ctx = usePlugin<typeof Details>()
  const changes = ctx.use(Changes)
  const review = useMemo(() => {
    const live = changes()
    return live.status === "active" ? live.value : undefined
  }, [])

  // Keep uncommitted changes fresh only while the project menu is visible.
  useKeyed(changes, (service) =>
    useKeyed(
      () => props.shown && !!props.session.project?.vcs && props.screen,
      (screen) =>
        useEffect(() => {
          return service.watch(screen, "details")
        }, []),
    ),
  )
  return (
    review &&
    props.session.project?.vcs && (
      <Menu.Item onSelect={() => review?.open(props.session)}>
        <Icon name="review" className="text-v2-icon-icon-muted" />
        <span className="flex min-w-0 items-center gap-2">
          {review?.details(props.session) ? (
            (review?.details(props.session)).length > 0 ? (
              <>
                <span className="min-w-0 truncate">
                  {ctx.plural("ui.sessionTurn.diffs.changed", (review?.details(props.session)).length)}
                </span>
                <span className="shrink-0 text-v2-text-text-muted">·</span>
                <DiffChanges appearance="standard" changes={[...review?.details(props.session)]} />
              </>
            ) : (
              <span className="truncate text-v2-text-text-muted">{ctx.t("noChanges")}</span>
            )
          ) : (
            <span className="truncate text-v2-text-text-muted">{ctx.t("loadingChanges")}</span>
          )}
        </span>
      </Menu.Item>
    )
  )
}
