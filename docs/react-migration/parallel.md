# Parallel migration: how the work is split

The remaining 1546 files and 23417 errors are mostly independent per package,
so they run in parallel worktrees. This file is the contract between them: what
each lane owns, what must not be touched, and what a lane must not do.

## Why worktrees and not branches in one directory

Two agents editing the same working directory overwrite each other silently.
Each lane gets its own `git worktree`, so a conflict is a merge conflict — an
event with a diff — instead of a lost edit.

`node_modules` is the only cost: 2.7 GB per worktree, but `bun install` fills it
from the shared cache in about a minute.

## Lanes

| Lane | Owns | Depends on | Can start |
|---|---|---|---|
| **ui** | `packages/ui/**` | nothing | now |
| **session-ui** | `packages/session-ui/**` | ui's exports stay stable | now |
| **client** | `packages/client/**` | nothing | done (0 errors) |
| **aix** | `packages/aix/**` | nothing | done (10 errors, contracts only) |
| **gui-plugins** | `packages/gui-plugins/**` | ui + aix | now |
| **app-core** | `packages/app/src/{runtime,shell,tools,utils}/**` | ui, client | now |
| **app-session** | `packages/app/src/{session,composer}/**` | ui, client | now |
| **app-settings** | `packages/app/src/{settings,providers,workspaces,knowledge,home,new-session}/**` | ui, client | now |
| **web** | `packages/web/**` | ui | now |
| **stories** | `packages/stories/**` | ui | last (large, low value) |
| **desktop** | `packages/desktop/**` | everything | last |

`desktop` is last on purpose: 8820 of its 8991 errors are the upstream packages
compiled through project references, so it cannot converge before they do.

## Rules every lane follows

1. **Stay inside your lane.** Editing another package's file creates a conflict
   that blocks everyone. If a lane needs an upstream change, it reports the need
   instead of making it.

2. **No type-error suppression.** `as any`, `as unknown as`, `@ts-ignore`,
   `@ts-expect-error` added to silence an error, and widening a prop to `any` or
   an index signature are all rejected at review. A genuine widening needs a
   same-line comment explaining why the type cannot be narrower.

3. **No compatibility shims.** Do not write `count()` wrappers so a Solid call
   site keeps working, and do not keep a Solid component behind a React
   re-export. Convert the call site.

4. **Accessors become values.** Solid's `x()` reads a signal. In React `x` is
   the value. Every call site changes; none keeps the parentheses.

5. **Effect dependencies are derived, never defaulted.** Read the body, name
   what it synchronizes with, and list exactly those. `[]` means "on mount" and
   must be justified as such.

6. **`<Show>` is a ternary, `<For>` is a map.** No shim components.

7. **State has one home** — `docs/react-migration/architecture.md` rule 8.

8. **A store inside a component body is a bug.** Nine of ten are `useState` in
   disguise; the tenth is a real external store and belongs at module level.

## Reporting

Each lane reports, when it finishes or stalls:

- files still carrying Solid APIs (before → after)
- type errors (before → after), by package
- what it could not do and why
- anything it changed outside its lane (should be nothing)

## What "done" means for a lane

Its package's `bun run typecheck:tsc` reports zero errors that its own files
cause, and no file in the package still calls a Solid API.

Upstream errors that appear in its output (because `tsc` follows imports) do not
count against it — they are the other lane's work.
