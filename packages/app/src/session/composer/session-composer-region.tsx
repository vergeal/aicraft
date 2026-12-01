/** @jsxImportSource react */
import { clsx } from "clsx"
import { ReactNode, useCallback, useRef } from "react"
import { SessionElicitationDock } from "@/session/requests/session-elicitation-dock"
import { SessionPermissionDock } from "@/session/requests/session-permission-dock"
import { SessionQuestionDock } from "@/session/requests/session-question-dock"
import { questionMotion } from "@/session/requests/question-motion"
import { useSettings } from "@/settings/model"
import { SessionWebSearchDock } from "@/session/requests/session-websearch-dock"
import type { SessionComposerRegionController } from "./session-composer-region-controller"
import { ComposerMorph, Grow } from "./spring-height"
type SessionComposerRegionState = Pick<
  SessionComposerRegionController["state"],
  | "questionRequest"
  | "elicitationRequest"
  | "websearch"
  | "permissionRequest"
  | "permissionResponding"
  | "decide"
  | "blocked"
>
export type SessionComposerRegionViewController = Pick<
  SessionComposerRegionController,
  "centered" | "onResponseSubmit" | "setDockRef" | "child" | "showComposer"
> & {
  state: SessionComposerRegionState
}
export function SessionComposerRegion(props: {
  controller: SessionComposerRegionViewController
  above?: ReactNode
  composer: ReactNode
  subagent: ReactNode
}) {
  const controller = props.controller
  // `setDockRef` writes state, and React detaches a callback ref whose identity changed by calling it with null. Bound
  // straight to the ref, that detach wrote `null` beside the element and re-rendered the dock forever. Hold one
  // stable callback and ignore the detach, which only means the element is leaving.
  const dockRef = useRef(controller.setDockRef)
  dockRef.current = controller.setDockRef
  const attachDock = useCallback((element: HTMLDivElement | null) => {
    if (element) dockRef.current(element)
  }, [])
  const settings = useSettings()
  // 这一组请求来自 data 快照，随响应与事件变化；冻结首渲染会让面板永远停在 composer 面。
  const face = (() => {
    const websearch = controller.state.websearch.request
    const question = controller.state.questionRequest
    const elicitation = controller.state.elicitationRequest
    const permission = controller.state.permissionRequest
    const composer = controller.showComposer && !controller.child && !controller.state.blocked
    return {
      key: composer ? "composer" : "docks",
      websearch,
      question,
      elicitation,
      permission,
      composer,
    }
  })()
  return (
    <div
      ref={attachDock}
      data-component="session-composer-dock"
      data-face={face.key}
      className={clsx("w-full shrink-0 flex flex-col justify-center items-center pointer-events-none", {
        "pb-3": !face.composer,
        "pb-0.5": face.composer,
      })}
    >
      {/* Only the docks and composer take the pointer; the gaps beside them belong to the timeline underneath. */}
      <div
        className={clsx({
          "w-full px-4 *:pointer-events-auto md:mx-auto md:max-w-[var(--container-session,840px)]": true,
        })}
      >
        <div className="relative z-[70] flex flex-col">
          {props.above}
          <ComposerMorph
            face={face}
            instant={(face) => !!face.question && (!settings.general.newQuestionUI || !questionMotion())}
          >
            {(current) => (
              <div className="flex flex-col">
                <Grow when={current.websearch} fade card className={controller.child ? "mb-2" : undefined}>
                  <SessionWebSearchDock model={controller.state.websearch} onSubmit={controller.onResponseSubmit} />
                </Grow>
                <Grow
                  when={current.question}
                  instant={!settings.general.newQuestionUI || !questionMotion()}
                  fade
                  card
                  className={controller.child ? "mb-2" : undefined}
                >
                  {(request) => <SessionQuestionDock request={request} onSubmit={controller.onResponseSubmit} />}
                </Grow>

                <Grow when={current.elicitation} fade card className={controller.child ? "mb-2" : undefined}>
                  {(request) => <SessionElicitationDock request={request} onSubmit={controller.onResponseSubmit} />}
                </Grow>

                <Grow when={current.permission} fade card className={controller.child ? "mb-2" : undefined}>
                  {(request) => (
                    <SessionPermissionDock
                      request={request}
                      responding={controller.state.permissionResponding}
                      onDecide={(response) => {
                        controller.onResponseSubmit()
                        controller.state.decide(response)
                      }}
                    />
                  )}
                </Grow>

                {current.composer && (
                  <div
                    className={clsx({
                      "relative z-[70]": true,
                    })}
                  >
                    {props.composer}
                  </div>
                )}
              </div>
            )}
          </ComposerMorph>
          {controller.showComposer && controller.child && props.subagent}
        </div>
      </div>
    </div>
  )
}
