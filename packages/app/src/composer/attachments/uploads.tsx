/** @jsxImportSource react */
import { useEffect, useRef, useSyncExternalStore } from "react"
import { Icon } from "@aicraft/ui/icon"
import { Toast, toaster } from "@aicraft/ui/toast"
import { useLanguage } from "@/runtime/i18n/language"
export type Upload = {
  id: string
  filename: string
  mime: string
  size: number
  loaded: number
  cancel: () => void
  /** Set when the upload failed; the item stays listed so the row can explain why. */
  error?: string
}

// Uploads outlive the composer that started them, so one process-wide list feeds every chip and the single progress
// toast. Nothing renders inside the app's tree reads it through `useState`; the toast reads it through a subscription,
// which is why the value and its listeners live here rather than in a component.
let items: Upload[] = []
const listeners = new Set<() => void>()
const publish = (next: Upload[]) => {
  items = next
  for (const listener of listeners) listener()
}
const subscribe = (listener: () => void) => {
  listeners.add(listener)
  return () => listeners.delete(listener)
}
const remove = (id: string) => publish(items.filter((item) => item.id !== id))
export const uploads = {
  items: () => items,
  subscribe,
  dismiss: remove,
  /** Runs `work` while the upload is listed. Resolves to undefined when the user cancels it. */
  async track<T>(
    input: Pick<Upload, "id" | "filename" | "mime" | "size">,
    work: (report: (loaded: number) => void, signal: AbortSignal) => Promise<T>,
  ): Promise<T | undefined> {
    const controller = new AbortController()

    // The work may wait where it cannot observe the signal, such as a request queued behind others, so cancelling
    // settles without it.
    const cancelled = new Promise<undefined>((resolve) =>
      controller.signal.addEventListener("abort", () => resolve(undefined), {
        once: true,
      }),
    )
    publish([
      ...items,
      {
        ...input,
        loaded: 0,
        cancel: () => controller.abort(),
      },
    ])
    try {
      const result = await Promise.race([
        work(
          (loaded) => publish(items.map((item) => (item.id === input.id ? { ...item, loaded } : item))),
          controller.signal,
        ),
        cancelled,
      ])
      remove(input.id)
      return result
    } catch (error) {
      if (controller.signal.aborted) {
        remove(input.id)
        return undefined
      }

      // Keep a failed row in place with the reason, so the failure is visible after the toast would go.
      const reason = error instanceof Error ? error.message : String(error)
      publish(items.map((item) => (item.id === input.id ? { ...item, error: reason } : item)))
      throw error
    }
  },
}

// Sonner builds toast content outside the app's React tree, so the host lives in the providers and lends the content
// its language instance; the progress rows subscribe to the upload list themselves.
export function UploadToastHost() {
  const language = useLanguage()
  const active = useRef<{ id: number; dispose: () => void } | undefined>(undefined)
  const dismiss = () => {
    if (!active.current) return
    toaster.dismiss(active.current.id)
    active.current = undefined
  }
  const uploading = useSyncExternalStore(subscribe, () => items.length > 0, () => false)
  useEffect(() => {
    if (!uploading) return dismiss()
    if (active.current) return
    const id = toaster.show((props) => <UploadToast toastId={props.toastId} language={language} />, {
      persistent: true,
      resize: () => items.length,
    })
    active.current = { id, dispose: () => {} }
  }, [uploading])
  useEffect(() => dismiss, [])
  return null
}

function UploadToast(props: { toastId: number; language: ReturnType<typeof useLanguage> }) {
  const list = useSyncExternalStore(subscribe, () => items, () => items)
  const percent = (item: Upload) => (item.size === 0 ? 100 : Math.floor((item.loaded / item.size) * 100))
  return (
    <Toast toastId={props.toastId}>
      <Toast.Content>
        {list.map((item) =>
          !item.error ? (
            <div data-component="upload-row" key={item.id}>
              <div data-slot="upload-row-label">
                <span data-slot="upload-row-name" title={item.filename}>
                  {item.filename}
                </span>
                <span data-slot="upload-row-percent">
                  {props.language.t("prompt.toast.uploading.percent", {
                    percent: percent(item),
                  })}
                </span>
              </div>
              <div data-slot="upload-row-track">
                <div
                  data-component="upload-progress"
                  role="progressbar"
                  aria-label={item.filename}
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-valuenow={percent(item)}
                >
                  <div
                    data-slot="upload-progress-bar"
                    style={{
                      width: `${percent(item)}%`,
                    }}
                  />
                </div>
                <button
                  type="button"
                  data-slot="upload-row-cancel"
                  aria-label={props.language.t("prompt.toast.uploading.cancelFile", {
                    filename: item.filename,
                  })}
                  onClick={() => item.cancel()}
                >
                  <Icon name="outline-xmark" />
                </button>
              </div>
            </div>
          ) : (
            <div data-component="upload-row" data-error="true" role="alert" key={item.id}>
              <div data-slot="upload-row-label">
                <span data-slot="upload-row-name" title={item.filename}>
                  {item.filename}
                </span>
                <button
                  type="button"
                  data-slot="upload-row-cancel"
                  aria-label={props.language.t("common.dismiss")}
                  onClick={() => uploads.dismiss(item.id)}
                >
                  <Icon name="outline-xmark" />
                </button>
              </div>
              <span data-slot="upload-row-error">{item.error}</span>
            </div>
          ),
        )}
      </Toast.Content>
    </Toast>
  )
}
