/** @jsxImportSource react */
import { useMemo, useState } from "react"
import type { SessionUserActions } from "../actions"
import { CurrentUserMessageDisplay } from "./message-content"
import { CurrentSessionProviders } from "../storybook/current-session-story"
import { CURRENT_SESSION_ID, STORY_MODEL, STORY_TIME } from "../storybook/current-session-fixtures"
export default {
  title: "AI Craft/Conversation/Prompt message",
  id: "current-prompt-message",
  parameters: {
    layout: "fullscreen",
  },
}
export const Pending = {
  render: () => {
    const statuses = ["delivered", "starting", "steering", "stranded", "queued"] as const
    const [state, setState] = useState<{
      status: (typeof statuses)[number]
      voice: boolean
      text: boolean
      grouped: boolean
      changed: boolean
      fails: boolean
      failures: number
    }>({
      status: "steering",
      voice: false,
      text: true,
      grouped: false,
      changed: false,
      fails: false,
      failures: 0,
    })

    // A failing host rejects, like a server error, and leaves the message as it was.
    const attempt = async (apply: () => void) => {
      if (!state.fails) return apply()
      setState((current) => ({ ...current, failures: current.failures + 1 }))
      throw new Error("Request failed")
    }

    // The prompt before this one; a waiting steer names only the agent and model it changes.
    const previousSelection = () => ({
      agent: "build",
      model: state.changed
        ? {
            ...STORY_MODEL,
            variant: "precise",
          }
        : STORY_MODEL,
    })
    const message = useMemo(
      () => ({
        id: "msg_pending_prompt_story",
        type: "user",
        text: state.text ? "Keep the prompt styling consistent with the rest of the timeline." : "",
        time: {
          created: STORY_TIME,
        },
        files: state.text
          ? []
          : [
              {
                name: "notes.json",
                mime: "application/json",
                data: "e30=",
                source: {
                  type: "inline",
                },
              },
            ],
      }),
      [],
    )
    const document = useMemo(
      () => ({
        sessionID: CURRENT_SESSION_ID,
        messages: [message],
        status: {
          type: "idle" as const,
        },
        diffs: [],
      }),
      [message],
    )
    const actions = {
      revert: () => attempt(() => {}),
      fork: () => attempt(() => {}),
      pending: {
        status: () => (state.status === "delivered" ? undefined : state.status),
        queue: () => attempt(() => setState((current) => ({ ...current, status: "queued" }))),
        remove: () => attempt(() => setState((current) => ({ ...current, status: "delivered" }))),
      },
    } satisfies SessionUserActions
    return (
      <section className="mx-auto flex w-full max-w-[840px] flex-col gap-8 p-6">
        <div className="flex flex-wrap items-center gap-4">
          <label>
            Delivery state{" "}
            <select
              aria-label="Delivery state"
              value={state.status}
              onChange={(event) => {
                const status = statuses.find((status) => status === event.currentTarget.value)
                if (status) setState((current) => ({ ...current, status: status }))
              }}
            >
              {statuses.map((status) => (
                <option value={status}>{status[0].toUpperCase() + status.slice(1)}</option>
              ))}
            </select>
          </label>
          <label>
            <input
              type="checkbox"
              checked={state.voice}
              onChange={(event) => setState((current) => ({ ...current, voice: event.currentTarget.checked }))}
            />{" "}
            Voice message
          </label>
          <label>
            <input
              type="checkbox"
              checked={state.text}
              onChange={(event) => setState((current) => ({ ...current, text: event.currentTarget.checked }))}
            />{" "}
            Prompt text
          </label>
          <label>
            <input
              type="checkbox"
              checked={state.grouped}
              onChange={(event) => setState((current) => ({ ...current, grouped: event.currentTarget.checked }))}
            />{" "}
            Grouped prompts
          </label>
          <label>
            <input
              type="checkbox"
              checked={state.changed}
              onChange={(event) => setState((current) => ({ ...current, changed: event.currentTarget.checked }))}
            />{" "}
            Changes model
          </label>
          <label>
            <input
              type="checkbox"
              checked={state.fails}
              onChange={(event) => setState((current) => ({ ...current, fails: event.currentTarget.checked }))}
            />{" "}
            Actions fail
          </label>
          <output aria-label="Failed actions">{state.failures}</output>
        </div>
        <CurrentSessionProviders document={document}>
          {state.grouped && state.text && (
            <CurrentUserMessageDisplay
              sessionID={CURRENT_SESSION_ID}
              message={{
                ...message,
                id: "msg_pending_prompt_above",
              }}
              text="Keep the earlier prompt in the same run."
              agent="build"
              model={STORY_MODEL}
              previousSelection={previousSelection()}
              actions={actions}
              run={{
                above: false,
                below: true,
              }}
            />
          )}
          <CurrentUserMessageDisplay
            sessionID={CURRENT_SESSION_ID}
            message={message}
            text={message.text}
            agent="build"
            model={STORY_MODEL}
            previousSelection={previousSelection()}
            voice={state.voice}
            actions={actions}
            run={{
              above: state.grouped && state.text,
              below: false,
            }}
          />
        </CurrentSessionProviders>
      </section>
    )
  },
}
