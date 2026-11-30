/** @jsxImportSource react */
import { describe, expect, mock, test } from "bun:test"
import { flushSync } from "react-dom"
import { createRoot } from "react-dom/client"
import type { PromptProjectControls } from "./selector"
mock.module("@/runtime/i18n/language", () => ({
  useLanguage: () => ({
    t: (key: string) => key,
  }),
}))
const { createPromptProjectController } = await import("./selector")

/** Runs the controller inside a mounted React tree, as the New Session screen does. */
function renderController(controls: PromptProjectControls) {
  let controller: ReturnType<typeof createPromptProjectController> | undefined
  function Probe() {
    controller = createPromptProjectController({ controls: () => controls })
    return null
  }
  const root = createRoot(document.createElement("div"))
  flushSync(() => root.render(<Probe />))
  if (!controller) throw new Error("controller did not render")
  return controller
}
describe("new session project selection", () => {
  test("shows the current project's appearance before its worktree inventory loads", () => {
    const generic = {
      id: "other",
      worktree: "/other",
    }
    const current = {
      id: "current",
      worktree: "/repo",
      name: "My custom name",
      icon: {
        override: "data:image/png;base64,AAAA",
      },
    }
    const controls: PromptProjectControls = {
      available: [generic, current],
      directory: "/repo/.aicraft/worktree/feature",
      projectID: "current",
      select() {},
      add() {},
    }
    {
      const controller = renderController(controls)
      expect(controller.selected()).toEqual(current)
    }
  })
  test("does not select a matching project ID from another server", () => {
    const remote = {
      id: "shared",
      worktree: "/remote",
      server: {
        key: "remote",
        name: "Remote",
        kind: "remote" as const,
      },
    }
    const local = {
      id: "shared",
      worktree: "/local",
      server: {
        key: "sidecar",
        name: "hailmary",
        kind: "current" as const,
      },
    }
    const controls: PromptProjectControls = {
      available: [remote, local],
      directory: "/local/feature",
      projectID: "shared",
      server: "sidecar",
      select() {},
      add() {},
    }
    {
      const controller = renderController(controls)
      expect(controller.selected()).toEqual(local)
    }
  })
  test("lists every server's projects in one list: used first, then the rest, each by recent activity", () => {
    const local = {
      key: "sidecar",
      name: "hailmary",
      kind: "current" as const,
    }
    const apollo = {
      key: "http://apollo:4096",
      name: "apollo",
      kind: "remote" as const,
    }
    const entry = (id: string, server: typeof local | typeof apollo, active: number, used: boolean) => ({
      id,
      worktree: `/${id}`,
      server,
      used,
      time: {
        active,
      },
    })

    // The same directory on two servers stays two rows.
    const controls: PromptProjectControls = {
      available: [
        entry("local-unused", local, 9, false),
        entry("local-used", local, 2, true),
        entry("opencode", local, 1, true),
        entry("apollo-unused", apollo, 5, false),
        entry("opencode", apollo, 3, true),
      ],
      directory: "/elsewhere",
      server: "sidecar",
      select() {},
      add() {},
    }
    {
      const controller = renderController(controls)
      expect(controller.projects.map((project) => `${project.server?.name}:${project.id}`)).toEqual([
        "apollo:aicraft",
        "hailmary:local-used",
        "hailmary:aicraft",
        "hailmary:local-unused",
        "apollo:apollo-unused",
      ])
    }
  })
})
