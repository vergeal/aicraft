export * as BrowserSkill from "./skill.js"

import { AbsolutePath } from "@aicraft/schema/schema"
import { Skill } from "@aicraft/schema/skill"
import { Effect } from "effect"
import { existsSync } from "node:fs"
import { readFile } from "node:fs/promises"
import { join } from "node:path"

export const id = Skill.ID.make("webwright")

/** Model-visible, so it is English like every other prompt-side string. */
export const description =
  "Operate a dedicated Playwright browser through the `webwright.*` tools: list and switch tabs, read page structure, click and fill forms, run page scripts, take screenshots and scrape content. Load this skill before the first `webwright.*` call."

/**
 * The body lives in `skills/webwright/SKILL.md` so the same file is both what the app lists and what the model reads.
 * A packaged desktop app copies the file under its resources tree and tells the sidecar where that is.
 */
export function skillPath() {
  const resources = process.env.AICRAFT_BUILTIN_ASSETS
  const candidates = [
    join(import.meta.dir, "..", "skills", "webwright", "SKILL.md"),
    join(import.meta.dir, "..", "..", "skills", "webwright", "SKILL.md"),
    ...(resources ? [join(resources, "webwright", "SKILL.md")] : []),
  ]
  return candidates.find((path) => existsSync(path)) ?? candidates[0]!
}

/**
 * Load the skill body from the package rather than pasting it into this module: the package ships SKILL.md as data,
 * so the same file is what the app lists in `display.skills` and what the model reads.
 */
export function load() {
  return Effect.promise(async () => {
    const path = skillPath()
    return Skill.Info.make({
      id,
      name: Skill.Name.make("Webwright"),
      description,
      path: AbsolutePath.make(path),
      content: await readFile(path, "utf8"),
    })
  })
}
