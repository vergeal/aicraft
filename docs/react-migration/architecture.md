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
