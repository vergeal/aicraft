export * as InstructionBuiltIns from "./builtins.js"

import { makeLocationNode } from "@aicraft/util/effect/app-node"
import { Context, DateTime, Effect, Layer, Schema } from "effect"
import { Global } from "@aicraft/util/global"
import { Location } from "../location.js"
import type { SessionSchema } from "../session/schema.js"
import { Instructions } from "./index.js"

export interface Interface {
  readonly load: (sessionID: SessionSchema.ID) => Effect.Effect<Instructions.List>
}

export class Service extends Context.Service<Service, Interface>()("@aicraft/InstructionBuiltIns") {}

const layer = Layer.effect(
  Service,
  Effect.gen(function* () {
    const global = yield* Global.Service
    const location = yield* Location.Service
    return Service.of({
      load: (sessionID) =>
        Effect.succeed(
          Instructions.combine([
            Instructions.make({
              key: Instructions.Key.make("core/environment"),
              // No turn layer. The directory, platform, scratch path, Session identity and date do not change
              // while a Session runs, so declaring L5 re-sent the block on every one of 1536 steps. Frozen into
              // the baseline, it reaches the request once; a location change becomes an L4 notice through the
              // ledger, which is what `changed` below is for. The date shares this source rather than owning
              // one: it is the same kind of runtime fact, and a second key header cost more than the
              // day-crossing notice.
              codec: Schema.toCodecJson(Schema.String),
              read: Effect.gen(function* () {
                const date = yield* DateTime.now
                return [
                  "<env>",
                  `  Working directory: ${location.directory}`,
                  `  Workspace root folder: ${location.project.directory}`,
                  `  Is directory a git repo: ${location.vcs?.type === "git" ? "yes" : "no"}`,
                  `  Platform: ${process.platform}`,
                  `  Session: ${sessionID}`,
                  `  Prefer ${global.tmp} over generic system temporary directories such as /tmp; it is pre-created and approved for external access.`,
                  "</env>",
                  `Today's date: ${DateTime.formatIsoDate(date)}`,
                ].join("\n")
              }),
              render: {
                initial: (environment) => environment,
                // The baseline stays frozen for the epoch, so a change is stated once as an L4 notice
                // instead of rewriting L1 every step. The next compaction bakes it into the baseline.
                changed: (_previous, environment) => ["You are running in a new environment:", environment].join("\n"),
              },
            }),
          ]),
        ),
    })
  }),
)

export const node = makeLocationNode({ service: Service, layer, deps: [Global.node, Location.node] })
