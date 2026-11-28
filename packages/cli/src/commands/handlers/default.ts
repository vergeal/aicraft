import { Effect } from "effect"
import { Commands } from "../commands"
import { Runtime } from "../../framework/runtime"

export default Runtime.handler(Commands, () =>
  Effect.fail(
    new Error(
      "The interactive terminal interface has been removed. Use the AI Craft desktop client, or `aicraft run <message>` for one-off prompts.",
    ),
  ),
)
