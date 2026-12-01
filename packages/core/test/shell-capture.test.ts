import { expect } from "bun:test"
import path from "path"
import { rm } from "fs/promises"
import { Effect } from "effect"
import { AppNodeBuilder } from "@aicraft/core/effect/app-node-builder"
import { Config } from "@aicraft/core/config"
import { Environment } from "@aicraft/core/environment/index"
import { Location } from "@aicraft/core/location"
import { Shell } from "@aicraft/core/shell"
import { Global } from "@aicraft/util/global"
import { hostEnvironmentLayer } from "./fixture/environment"
import { tempGlobalLayer } from "./fixture/global"
import { tempLocationLayer } from "./fixture/location"
import { it } from "./lib/effect"

it.live("captures output after the shell output directory is removed", () =>
  Effect.gen(function* () {
    const shell = yield* Shell.Service

    const first = yield* shell.create({ command: "echo first", timeout: 0 })
    yield* shell.result(first)

    // A long-lived service can outlive its capture directory; the next command must recreate it
    // instead of silently reporting "(no output)" with a healthy exit code.
    yield* Effect.promise(() => rm(path.dirname(first.file), { recursive: true, force: true }))

    const second = yield* shell.create({ command: "echo second", timeout: 0 })
    const result = yield* shell.result(second)

    expect(result.capture?.output).toContain("second")
  }).pipe(
    Effect.provide(
      AppNodeBuilder.build(Shell.node, [
        Location.node.replace(tempLocationLayer),
        Global.node.replace(tempGlobalLayer),
        Config.node.replace(Config.testLayer()),
        Environment.node.replace(hostEnvironmentLayer),
      ]),
    ),
  ),
)
