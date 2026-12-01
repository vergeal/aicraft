/** @jsxImportSource react */
import { Aicraft, type ExperimentalMigrationV1StatusOutput } from "@aicraft/client/promise"
import { useLanguage } from "@aicraft/app/desktop"
import { Loader } from "@aicraft/ui/loader"
import { showToast, toaster, Toast } from "@aicraft/ui/toast"
import { createStore, type Store } from "@aicraft/ui/state"
import { useStoreValue } from "@aicraft/ui/state/react"
import { useEffect, useRef, useState } from "react"
import type { ServerReadyData } from "../shared/ipc-contract"

type Progress = Extract<ExperimentalMigrationV1StatusOutput, { status: "running" }>["progress"]

type Language = ReturnType<typeof useLanguage>

/**
 * Watches the v1 migration and reports it through a persistent toast.
 *
 * The poll is keyed on the server URL: a window whose sidecar moves to a new origin has to watch the new one, and the
 * mount-only subscription kept polling the old address after it went away.
 */
export function MigrationStatus(props: { server: ServerReadyData }) {
  const language = useLanguage()
  // The toast renders in its own root, so progress reaches it through a store both sides read.
  const [progressStore] = useState(() => createStore<{ progress: Progress | undefined }>({ progress: undefined }))
  const toastID = useRef<number | undefined>(undefined)
  const url = props.server.url
  // The toast copy is read when a failure happens, not when the poll was armed.
  const languageRef = useRef(language)
  languageRef.current = language

  const hide = () => {
    if (toastID.current !== undefined) toaster.dismiss(toastID.current)
    toastID.current = undefined
  }
  const show = () => {
    if (toastID.current !== undefined) return
    toastID.current = toaster.show(
      ({ toastId }) => <MigrationToast toastId={toastId} store={progressStore} languageRef={languageRef} />,
      { persistent: true },
    )
  }

  useEffect(() => {
    const abort = new AbortController()
    // The main process credentials sidecar requests; see `wireRendererHeaders`.
    const client = Aicraft.make({ baseUrl: url })
    void (async () => {
      await wait(1_000, abort.signal)
      if (abort.signal.aborted) return
      while (true) {
        const status = await client.experimental.migration.v1.status({ signal: abort.signal })
        progressStore.setState({ progress: status.status === "running" ? status.progress : undefined })
        if (status.status === "running") show()
        else hide()
        if (status.status === "completed") return
        if (status.status === "error") throw new Error(status.error)
        await wait(1_000, abort.signal)
      }
    })().catch((error: unknown) => {
      if (abort.signal.aborted) return
      hide()
      showToast({
        variant: "error",
        title: languageRef.current.t("toast.migration.failed.title"),
        description: error instanceof Error ? error.message : String(error),
        duration: 10_000,
      })
    })
    return () => {
      abort.abort()
      hide()
    }
  }, [url, progressStore])
  return null
}

function MigrationToast(props: {
  toastId: number
  store: Store<{ progress: Progress | undefined }>
  languageRef: { current: Language }
}) {
  const { progress } = useStoreValue(props.store)
  return (
    <Toast toastId={props.toastId}>
      <div data-slot="toast-v2-header" className="col-span-full">
        <Toast.Icon>
          <Loader />
        </Toast.Icon>
        <Toast.Content>
          <Toast.Title dir="auto">{formatProgress(progress, props.languageRef.current)}</Toast.Title>
        </Toast.Content>
      </div>
    </Toast>
  )
}

function formatProgress(progress: Progress | undefined, language: Language) {
  if (!progress) return ""
  if (progress.label === "Clearing old events") return language.t("toast.migration.progress.clearingOldEvents")
  if (progress.label === "Migrating sessions") {
    if (progress.numerator === undefined) return language.t("toast.migration.progress.migratingSessions")
    if (progress.denominator === undefined)
      return language.t("toast.migration.progress.migratingSessions.current", {
        current: progress.numerator,
      })
    return language.t("toast.migration.progress.migratingSessions.progress", {
      current: progress.numerator,
      total: progress.denominator,
    })
  }
  if (progress.numerator === undefined) return language.tDynamic("toast.migration.progress.working", progress.label)
  if (progress.denominator === undefined)
    return language.tDynamic("toast.migration.progress.working.current", `${progress.label} ${progress.numerator}`, {
      current: progress.numerator,
    })
  return language.tDynamic(
    "toast.migration.progress.working.progress",
    `${progress.label} ${progress.numerator}/${progress.denominator}`,
    {
      current: progress.numerator,
      total: progress.denominator,
    },
  )
}

function wait(delay: number, signal: AbortSignal) {
  return new Promise<void>((resolve) => {
    if (signal.aborted) return resolve()
    const timer = setTimeout(done, delay)
    signal.addEventListener("abort", done, { once: true })
    function done() {
      clearTimeout(timer)
      signal.removeEventListener("abort", done)
      resolve()
    }
  })
}
