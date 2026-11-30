import { Button } from "@aicraft/ui/button"
import { Dialog, DialogBody, DialogFooter, DialogHeader, DialogTitle } from "@aicraft/ui/dialog"
import { TextInput } from "@aicraft/ui/text-input"
import { useDialog } from "@aicraft/ui/context/dialog"
import { uuid } from "@aicraft/util/uuid"
import { KeyboardEvent, useEffect, useMemo, useRef, useState } from "react"
import { produce } from "immer"
import { useKeyed, usePlugin } from "@aicraft/aix/gui"
import type { SshConfig, SshPrompt } from "./contract"
import { sshName } from "./name"
import type { SshController } from "./state"
/** @jsxImportSource react */
export { default as css } from "./ssh.css?inline"
export function DialogSsh(props: {
  ssh: SshController
  config?: SshConfig
  connect?: boolean
  promptOnly?: boolean
  /** Runs with the server id once it connects. Only the palette entry point opens a project. */
  onOpenProject?: (id: string) => void
  onConnected?: () => void
}) {
  const dialog = useDialog()
  const plugin = usePlugin()
  const ssh = props.ssh
  // Entry-point behavior is fixed for the lifetime of this dialog.
  const openProject = props.onOpenProject
  const id = props.config?.id ?? uuid()
  let cancelButton: HTMLButtonElement | undefined
  const [state, setState] = useState(() => ({
    target: props.config?.target ?? "",
    name: props.config?.name ?? "",
    started: !!props.promptOnly,
    // Counts `start` calls, each of which forgets the challenges shown before it.
    starts: 0,
    complete: false,
  }))
  // 连接过程（阶段、错误、提示）都写在这个条目上；冻结首渲染会让对话框永远停在"连接中"。
  const item = ssh.item(id)
  const error = useMemo(() => {
    if (ssh.error(id)) return plugin.t("common.requestFailed")
    const error = item?.error
    return error ? plugin.t(`error.${error}`) : undefined
  }, [item])
  const busy = useMemo(
    () => ssh.submitting(id) || (state.started && !ssh.error(id) && (item?.stage ?? "connecting") === "connecting"),
    [item],
  )
  const previousPrompt = useRef<SshPrompt | undefined>(undefined)
  const prompt = item?.prompt ?? (busy ? previousPrompt.current : undefined)
  previousPrompt.current = prompt
  // A new object for each challenge shown, and when one goes away.
  const challenge = useMemo(() => ({}), [prompt])

  // A challenge showed since the dialog opened, or since the last start when it was started again.
  const previousPrompted = useRef({ starts: state.starts, value: false })
  const prompted = (() => {
    const shown = !!prompt
    const previous = previousPrompted.current
    const next =
      previous.starts === state.starts
        ? { starts: state.starts, value: previous.value || shown }
        : { starts: state.starts, value: shown }
    previousPrompted.current = next
    return next
  })()

  // What the user typed belongs to the challenge it was typed for; the next one starts empty.
  const [typed, setTyped] = useState({
    challenge: challenge,
    value: "",
  })
  const response = () => {
    const current = typed
    return current.challenge === challenge ? current.value : ""
  }
  const waiting = () => busy || ssh.answered(id)
  const start = (replace = false) => {
    if (busy || !state.target.trim()) return
    setState((previous) => ({
      ...previous,
      started: true,
      starts: state.starts + 1,
    }))
    ssh.connect(
      {
        id,
        target: state.target,
        name: state.name,
      },
      {
        dialog: true,
        replace,
      },
    )
  }
  const respond = () => {
    const current = item?.prompt
    if (!current || waiting() || (!current.confirm && !response())) return
    ssh.respond(id, current.id, current.confirm ? "yes" : response())
  }

  // Never let a focused Continue button become Trust between SSH challenges.
  useKeyed(
    () => (prompt?.confirm ? challenge : undefined),
    () => queueMicrotask(() => cancelButton?.focus()),
  )

  // Closes the dialog once the server it started is ready.
  useKeyed(
    () => state.started && item?.stage === "ready" && !ssh.submitting(id) && !state.complete,
    () => {
      setState((state) =>
        produce(state, (draft) => {
          draft.complete = true
        }),
      )
      dialog.close()
      if (openProject) queueMicrotask(() => openProject(id))
      if (props.onConnected) queueMicrotask(props.onConnected)
    },
  )
  useEffect(() => {
    if (props.connect) start()
  }, [])
  useEffect(() => {
    return () => {
      if (state.started && !state.complete) ssh.cancel(id)
    }
  }, [])
  const keyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key !== "Enter" || event.nativeEvent.isComposing) return
    event.preventDefault()
    if (prompt) return
    start(item?.stage === "incompatible")
  }
  return (
    <Dialog fit className="settings-server-dialog">
      <DialogHeader hideClose={true}>
        <DialogTitle>
          {prompted.value || props.config
            ? plugin.t("connectTo", {
                host: sshName(state),
              })
            : plugin.t("add")}
        </DialogTitle>
      </DialogHeader>
      <DialogBody className="flex w-full min-w-0 flex-1 flex-col px-4 pt-4 pb-2">
        <div className="flex w-full min-w-0 flex-col gap-6">
          {!props.promptOnly && item?.stage !== "incompatible" && (!prompted.value || (!!error && !prompt)) && (
            <>
              <div className="flex w-full min-w-0 flex-col gap-2">
                <label className="settings-server-dialog-label" htmlFor="ssh-target">
                  {plugin.t("target")}
                </label>
                <TextInput
                  id="ssh-target"
                  type="text"
                  appearance="large"
                  className="!w-full self-stretch"
                  dir="ltr"
                  value={state.target}
                  autoFocus
                  placeholder={plugin.t("placeholder")}
                  spellCheck={false}
                  autoComplete="off"
                  disabled={busy || !!prompt}
                  invalid={!!error}
                  onInput={(event) =>
                    setState((state) =>
                      produce(state, (draft) => {
                        draft.target = event.currentTarget.value
                      }),
                    )
                  }
                  onKeyDown={keyDown}
                />
              </div>
              <div className="flex w-full min-w-0 flex-col gap-2">
                <label className="settings-server-dialog-label" htmlFor="ssh-name">
                  {plugin.t("form.name")}
                </label>
                <TextInput
                  id="ssh-name"
                  type="text"
                  appearance="large"
                  className="!w-full self-stretch"
                  dir="auto"
                  value={state.name}
                  placeholder={plugin.t("form.namePlaceholder")}
                  disabled={busy || !!prompt}
                  onInput={(event) =>
                    setState((state) =>
                      produce(state, (draft) => {
                        draft.name = event.currentTarget.value
                      }),
                    )
                  }
                  onKeyDown={keyDown}
                />
              </div>
            </>
          )}
          {item?.stage === "incompatible" && (
            <div className="flex w-full min-w-0 flex-col gap-2" role="status" aria-live="polite">
              <span className="text-14-medium text-v2-text-text-base">{plugin.t("stage.incompatible")}</span>
              <span className="text-13-regular text-v2-text-text-muted">{plugin.t("error.version")}</span>
            </div>
          )}
          {prompt && (
            <div className="flex w-full min-w-0 flex-col gap-2">
              <pre id="ssh-prompt" className="ssh-prompt" dir="auto">
                {prompt.text}
              </pre>
              {!prompt.confirm && (
                <TextInput
                  id="ssh-response"
                  aria-labelledby="ssh-prompt"
                  ref={(element) => {
                    if (!element) return
                    queueMicrotask(() => {
                      if (element.isConnected) element.focus()
                    })
                  }}
                  type="password"
                  appearance="large"
                  className="!w-full self-stretch"
                  autoFocus
                  value={response()}
                  autoComplete="off"
                  spellCheck={false}
                  disabled={waiting()}
                  onInput={(event) =>
                    setTyped({
                      challenge: challenge,
                      value: event.currentTarget.value,
                    })
                  }
                  onKeyDown={(event) => {
                    if (event.key === "Enter" && !event.nativeEvent.isComposing) {
                      event.preventDefault()
                      respond()
                    }
                  }}
                />
              )}
            </div>
          )}
          {error && (
            <span className="settings-server-dialog-error" role="alert">
              {error}
            </span>
          )}
        </div>
      </DialogBody>
      <DialogFooter>
        <Button
          ref={(element: HTMLButtonElement) => {
            cancelButton = element
          }}
          variant="neutral"
          onClick={() => dialog.close()}
        >
          {plugin.t("common.cancel")}
        </Button>
        {prompt ? (
          <Button variant="submit" disabled={waiting() || (!prompt.confirm && !response())} onClick={respond}>
            {waiting() ? plugin.t("stage.connecting") : plugin.t(prompt.confirm ? "trust" : "continue")}
          </Button>
        ) : (
          <Button
            variant="submit"
            disabled={busy || !state.target.trim()}
            onClick={() => start(item?.stage === "incompatible")}
          >
            {busy
              ? plugin.t("stage.connecting")
              : item?.stage === "incompatible"
                ? plugin.t("update")
                : props.config
                  ? plugin.t("connect")
                  : plugin.t("form.add")}
          </Button>
        )}
      </DialogFooter>
    </Dialog>
  )
}
