# Official plugins

Each directory is an AI Craft plugin. Plugins can be installed from Git URLs, not npm; the URL can omit a branch name to use the repository's default branch.

Most of these packages are not loaded automatically from a checkout. Do not add them to Core's dependencies, its built-in plugin registry, or the repository's `.aicraft/plugins/` directory.

**Webwright and DBRO are built in.** Their server entries are registered in `packages/core/src/plugin/internal.ts`, so they load with the app instead of being installed. Their identity, display, interpreter requirement and configuration live in code (`server/main.ts`), not in `METAINF`; `METAINF` and the pack scripts remain build metadata for the bundle form. Only their file assets ship as files: `packages/desktop/script/distribution.ts` copies the skill bodies, `assets/dbro` (Python executors) and `assets/playwright-core` into `resources/builtin`, the sidecar reads them through `AICRAFT_BUILTIN_ASSETS`, and a worktree run reads them relative to the module.

Every other package here is built into an `.aix`: `packages/desktop/script/distribution.ts` builds it, copies it, together with every directory under `skills/`, into the app's resources. On first launch the desktop copies that tree into the user's `~/.distribution/`, where Explore lists it, and never overwrites a file that already exists.

| Plugin                       | Directory                 | Form         |
| ---------------------------- | ------------------------- | ------------ |
| [Webwright](webwright/README.md) | `plugins/webwright` | built-in |
| [DBRO](dbro/README.md)       | `plugins/dbro`   | built-in |
| [Orchestrator](orchestrator/README.md) | `plugins/orchestrator` | `.aix` |
| [IT 工单](itsm/README.md)    | `plugins/itsm`   | `.aix`      |
