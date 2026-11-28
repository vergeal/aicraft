import { expect, test } from "bun:test"
import type { SessionMessageAssistantTool as WireTool } from "@aicraft/client/promise"
import type { SessionMessageAssistantTool as DisplayTool } from "@aicraft/util/tool-part"

// The util mirror must stay structurally identical to the generated wire type:
// both directions must assign cleanly, so a field added or retyped on either
// side fails typecheck instead of drifting silently.
const wireToDisplay = (value: WireTool): DisplayTool => value
const displayToWire = (value: DisplayTool): WireTool => value

test("tool-part mirrors the client wire types", () => {
  expect(wireToDisplay).toBeFunction()
  expect(displayToWire).toBeFunction()
})
