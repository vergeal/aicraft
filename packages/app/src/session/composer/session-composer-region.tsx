/** @jsxImportSource react */
import { clsx } from "clsx"
import { JSX, useMemo } from "react"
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
  above?: JSX.Element
  composer: JSX.Element
  subagent: JSX.Element
}) {
  const controller = props.controller
  const settings = useSettings()
  const face = useMemo(() => {
    const websearch = controller.state.websearch.request()
    const question = controller.state.questionRequest()
    const elicitation = controller.state.elicitationRequest()
    const permission = controller.state.permissionRequest()
    const composer = controller.showComposer() && !controller.child() && !controller.state.blocked()
    return {
      key: composer ? "composer" : "docks",
      websearch,
      question,
      elicitation,
      permission,
      composer,
    }
  }, [])
  return (
    <div
      ref={controller.setDockRef}
      data-component="session-composer-dock"
      data-face={face.key}
      className="w-full shrink-0 flex flex-col justify-center items-center pointer-events-none"
      className={clsx({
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
            instant={(face) => !!face.question && (!settings.general.newQuestionUI() || !questionMotion())}
          >
            {(current) => (
              <div className="flex flex-col">
                <Grow when={current().websearch} fade card className={controller.child() ? "mb-2" : undefined}>
                  <SessionWebSearchDock model={controller.state.websearch} onSubmit={controller.onResponseSubmit} />
                </Grow>
                <Grow
                  when={current().question}
                  instant={!settings.general.newQuestionUI() || !questionMotion()}
                  fade
                  card
                  className={controller.child() ? "mb-2" : undefined}
                >
                  {(request) => <SessionQuestionDock request={request} onSubmit={controller.onResponseSubmit} />}
                </Grow>

                <Grow when={current().elicitation} fade card className={controller.child() ? "mb-2" : undefined}>
                  {(request) => <SessionElicitationDock request={request} onSubmit={controller.onResponseSubmit} />}
                </Grow>

                <Grow when={current().permission} fade card className={controller.child() ? "mb-2" : undefined}>
                  {(request) => (
                    <SessionPermissionDock
                      request={request}
                      responding={controller.state.permissionResponding()}
                      onDecide={(response) => {
                        controller.onResponseSubmit()
                        controller.state.decide(response)
                      }}
                    />
                  )}
                </Grow>

                {current().composer && (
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
          {controller.showComposer() && controller.child() && props.subagent}
        </div>
      </div>
    </div>
  )
}
