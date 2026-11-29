/** @jsxImportSource react */
import { useRef, useState } from "react"
import { createFollowState, followAnchor, isFollowing, transitionFollow, type FollowEvent } from "./machine"

/**
 * The single source of truth for "follow the newest content": the virtualizer feeds it scroll geometry and the
 * reader's input, and everything else only expresses explicit intent.
 *
 * The machine state lives in a ref so handlers read it synchronously right after dispatching, while a version counter
 * is what re-renders the parts of the timeline that render from it. A session switch mounts a fresh machine, so a view
 * mounted for the new session starts out following.
 */
export function useTimelineFollow() {
  const state = useRef(createFollowState())
  const attempts = useRef(0)
  const [, bump] = useState(0)

  const peek = () => state.current
  const dispatch = (event: FollowEvent) => {
    const next = transitionFollow(state.current, event)
    // The transition returns the same object when nothing changes, so a no-op dispatch writes no render.
    if (next === state.current) return
    state.current = next
    bump((count) => count + 1)
  }
  return {
    state: peek,
    peek,
    following: () => isFollowing(peek()),
    anchor: () => followAnchor(peek()),
    dispatch,
    /** Queues a return to the end and returns its attempt, which the frame that scrolls hands back in `return.run`. */
    beginReturn: () => {
      attempts.current += 1
      dispatch({
        type: "return.start",
        attempt: attempts.current,
      })
      return attempts.current
    },
  }
}
export type TimelineFollow = ReturnType<typeof useTimelineFollow>
