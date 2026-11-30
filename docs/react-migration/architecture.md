# The React migration's architectural rules

The conversion from Solid is complete at the source level: no file imports
`solid-js`, and the packages that shipped Solid-only code are gone. What
remains is making the result *correct* — and the way to do that is to fix the
architecture the mechanical rewrite disturbed, not to silence type errors one by
one.

These rules decide how. They follow the dependency direction the repository
already declares (`Schema → Core/Protocol → Server`, UI on top) and the
"keep one function unless composable" style in the root `AGENTS.md`.

## 1. A package's dependency is part of its contract

`@aicraft/client` is consumed by `server`, `cli`, `sdk` and `desktop`, none of
which render. It therefore must not depend on React, or on anything that does.

- Data modules (`client`, `core`, `server`, `protocol`, `schema`) expose plain
  functions and subscribable values. They take a `dispose()` the caller owns.
- Only packages that render (`ui`, `session-ui`, `gui-plugins`, `app`,
  `desktop` renderer) may import React.

This is why `createData` returns a `dispose` rather than registering a hook:
lifecycle is an explicit part of the data layer's API, not an ambient owner.

## 2. Lifecycle is explicit at every boundary

Solid's owner tree tracked disposals implicitly. React has no such thing, so
every object that starts a subscription, a timer or a listener says so in its
return type:

```ts
const data = createData(config)
// … use it …
data.dispose()   // the caller owns this
```

A component wraps that in an effect; a test calls it directly. Never rely on
"something above will clean up".

## 3. State that no component reads is not component state

`useState` is for values a render reads. Data-layer bookkeeping (a location
override, an in-flight map, an attempt counter) lives in the module as a plain
variable or inside the store. Putting it in `useState` both forces a React
dependency and makes the value reset when React remounts a component the data
layer outlives.

## 4. Reactivity is a subscription, not a re-read

Solid's store was path-granular: reading `state.a.b` re-ran exactly the
consumers of `a.b`. React has no equivalent, so the conversion has two
obligations:

- a component reads through a selector, never the whole store;
- a value derived from other state is computed during render, not mirrored into
  a second store through an effect.

A migration that swaps `createMemo` for `useMemo` with an empty dependency array
is a bug: it silently freezes the value.

## 5. A headless component keeps its contract

`@kobalte/core` and `Radix` differ in *how* they compose, not in what they
provide. When replacing one with the other, the exported component keeps its
props and its `data-slot` attributes, because the stylesheet and every call site
depend on them. A structural rewrite that changes the public props is a breaking
change and needs the same treatment as any other.

## 6. Every conversion states what it replaces

Comments that describe Solid mechanisms ("Solid's owner", "createEffect") are
wrong once the code is React. Rewrite them to describe what the code does now;
do not leave a reader guessing which half of the file is current.

## 7. Fix the tool when the tool is wrong

The codemod produced the mechanical half of this migration. Where its output is
wrong in a *pattern* (an accessor call it could not inline, an object literal it
mangled), fix the codemod and re-run it. Hand-editing the same mistake across
fifty files is how a codebase ends up with fifty slightly different versions of
one rule.

## 8. State has exactly one home, chosen by who reads it

The conversion left three shapes for one job (a component's fields), and a
codebase with three habits is one nobody dares change. The rule:

| The state… | Lives in | Not in |
|---|---|---|
| only this component renders it | `useState` | a store |
| several fields move together, with transitions worth naming | `useReducer` | many `useState`s |
| is read by components that are not its owner, or by module-level code | an external store, subscribed through `useSyncExternalStore` | `useState` lifted into a context |
| is data-layer state (sessions, connection, cached reads) | external store, read with `getState()` / `subscribe()` | React state |

Two consequences worth stating plainly:

- **A store in a component body is always wrong.** `useState`-equivalent state
  created per render cannot be read by anything else, and reading it through
  `snapshot()` never re-renders. The 104 existing occurrences are this mistake
  and are being removed.
- **`snapshot()` is for code that does not render.** A component that reads
  `data.session.list()` gets the value at that moment; it will not update when
  the store does. A component that renders store data subscribes instead.

Solid made those two cases look identical (`store.x` was both a value and a
dependency). React does not, which is why this rule is explicit rather than
implied by the API.

### Current inventory (this migration)

Measured in `packages/app/src` at `208b89f0e2`:

| Shape | Count | Action |
|---|---|---|
| `createStore(…)` still called in a render body | 33 | `useStoreOnce` / `useRef` |
| `useMemo(fn, [])` — freezes the first render | 99 | compute during render |
| `useStore(store, selector)` subscriptions | 42 | the reader's job — see rule 4 |
| `solid-js` imports left | 4 | three are fixtures that assert the absence, one is a stack trace in a story |

The 99 empty-dependency memos are not one bug with 99 sites: some are genuine
(the first render's `props` of a component that cannot change them), most are
not (a value read from a store, a query, or the plugin registry). The rule is
mechanical — if the value can differ after the first render and the interface
should show it, it is a freeze.

### Answered: what re-renders on a data change

`createData` writes to a module-level store; the components that read it
subscribe with `useStore(store, selector)`. Two subscription points carry most
of it:

- `useServerSync` subscribes once to the synced store and mirrors `path` and
  `config` into it, so anything reading `ctx.sync.data` sees a new render.
- `GlobalProvider` watches the controller machine's `state`, and each
  `ServerControllerHost` bumps a revision when its synced `project` / `path` /
  `config` changes. Reading `ctx.projects` therefore re-renders after a project
  arrives, instead of handing out the snapshot the controller started with.

### Open question: the plugin registry is still a snapshot

`host.items(Registry)` / `host.list()` return a plain array. A component that
stores one in `useMemo(…, [])` renders the registry as it was on its first
render — usually empty, because plugin setup has not run yet. `usePluginItems`
subscribes to `host.stateStore` instead; every remaining `useMemo(…, [])` around
a plugin read is this bug, not a memo.
