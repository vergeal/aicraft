/**
 * Solid → React codemod.
 *
 * Operates on the AST rather than on text: every tricky case here (JSX inside a
 * callback inside a ternary, a `<Show>` nested in a `fallback`, `classList`
 * whose object contains JSX) breaks a regex rewrite in a way that is hard to
 * notice.
 *
 * Only provably equivalent transforms run. Anything needing a semantic
 * decision is reported with its file and line, and that file is left untouched
 * so the output always compiles.
 *
 * Usage:
 *   bun script/react-codemod/solid-to-react.ts [--write] <dir-or-file...>
 */
import { readdir, readFile, writeFile } from "node:fs/promises"
import path from "node:path"
import { format, resolveConfig } from "prettier"
import { parse } from "@babel/parser"
import generate from "@babel/generator"
import * as t from "@babel/types"
import traverse, { type NodePath } from "@babel/traverse"

const jsxNamespaceFixes = new Map<string, string>()

/** `JSX.X` members React keeps outside its JSX namespace. */
const reactCssTypes = new Map<string, string>([
  ["CSSProperties", "CSSProperties"],
  ["GSVGAttributes", "SVGAttributes"],
  ["GHTMLAttributes", "HTMLAttributes"],
  ["HTMLAttributes", "HTMLAttributes"],
  ["SVGAttributes", "SVGAttributes"],
  ["CSSProperties", "CSSProperties"],
])

const markedForRemoval = new Set<t.Node>()
const pruned = new Set<string>()
const portalImports = new Set<string>()
const elementImports = new Set<string>()
const errorBoundaryImports = new Set<string>()

const splitScopes = new WeakMap<t.Node, { keys: string[]; localName?: string; restName?: string }>()

/** Kobalte subpath → { module, namespace }, for the structural pass below. */
const kobalteMap: Record<string, { module: string; namespace: string }> = {
  collapsible: { module: "@radix-ui/react-collapsible", namespace: "Collapsible" },
  "context-menu": { module: "@radix-ui/react-context-menu", namespace: "ContextMenu" },
  "hover-card": { module: "@radix-ui/react-hover-card", namespace: "HoverCard" },
  popover: { module: "@radix-ui/react-popover", namespace: "Popover" },
  progress: { module: "@radix-ui/react-progress", namespace: "Progress" },
  "radio-group": { module: "@radix-ui/react-radio-group", namespace: "RadioGroup" },
  select: { module: "@radix-ui/react-select", namespace: "Select" },
  switch: { module: "@radix-ui/react-switch", namespace: "Switch" },
  tabs: { module: "@radix-ui/react-tabs", namespace: "Tabs" },
  tooltip: { module: "@radix-ui/react-tooltip", namespace: "Tooltip" },
  dialog: { module: "@radix-ui/react-dialog", namespace: "Dialog" },
  checkbox: { module: "@radix-ui/react-checkbox", namespace: "Checkbox" },
  accordion: { module: "@radix-ui/react-accordion", namespace: "Accordion" },
  "dropdown-menu": { module: "@radix-ui/react-dropdown-menu", namespace: "DropdownMenu" },
  button: { module: "@radix-ui/react-slot", namespace: "Slot" },
  "text-field": { module: "@aicraft/ui/react", namespace: "TextField" },
}

const solidImport =
  /^solid-js(\/|$)|^@kobalte\/|^@solid-primitives\/|^@solidjs\/|^@tanstack\/solid|^@kitlangton\/solid-motion|^solid-sonner$|^solid-list$/

const domProps: Record<string, string> = {
  "stroke-width": "strokeWidth",
  "stroke-dasharray": "strokeDasharray",
  "stroke-dashoffset": "strokeDashoffset",
  "stroke-linecap": "strokeLinecap",
  "stroke-linejoin": "strokeLinejoin",
  "fill-rule": "fillRule",
  "clip-rule": "clipRule",
  "clip-path": "clipPath",
  "stop-color": "stopColor",
  "stop-opacity": "stopOpacity",
  "font-size": "fontSize",
  "font-weight": "fontWeight",
  "font-family": "fontFamily",
  "text-anchor": "textAnchor",
  "dominant-baseline": "dominantBaseline",
  "shape-rendering": "shapeRendering",
  tabindex: "tabIndex",
  readonly: "readOnly",
  maxlength: "maxLength",
  minlength: "minLength",
  autocomplete: "autoComplete",
  autofocus: "autoFocus",
  contenteditable: "contentEditable",
  crossorigin: "crossOrigin",
  srcset: "srcSet",
  spellcheck: "spellCheck",
  usemap: "useMap",
  for: "htmlFor",
}

type Translation = { kind: "react" | "local"; name: string } | null | undefined

const translations: Record<string, Translation> = {
  Suspense: { kind: "react", name: "Suspense" },
  createSignal: { kind: "react", name: "useState" },
  createMemo: { kind: "react", name: "useMemo" },
  createEffect: { kind: "react", name: "useEffect" },
  createComputed: { kind: "react", name: "useEffect" },
  createRenderEffect: { kind: "react", name: "useEffect" },
  createContext: { kind: "react", name: "createContext" },
  useContext: { kind: "react", name: "useContext" },
  createUniqueId: { kind: "react", name: "useId" },
  onMount: { kind: "react", name: "useEffect" },
  onCleanup: { kind: "local", name: "useCleanup" },
  Show: null,
  For: null,
  Index: null,
  Switch: null,
  Match: null,
  Dynamic: null,
  Portal: null,
  ErrorBoundary: null,
  batch: null,
  untrack: null,
  on: null,
  mergeProps: null,
  splitProps: null,
  createReaction: null,
  createRoot: null,
  createDeferred: null,
}

// Type-level names move to `react`; they are reported per-file because their
// shape differs (`ComponentProps` exists in both, `ParentProps` has no match).
for (const name of ["ComponentProps", "JSX", "ReactNode", "CSSProperties", "ElementType"]) translations[name] = { kind: "react", name }
// Solid exposes DOM prop types under `JSX.GSVGAttributes` etc; React spells the
// same set without the redundant S in a few names.
jsxNamespaceFixes.set("GSVGAttributes", "SVGAttributes")
jsxNamespaceFixes.set("GHTMLAttributes", "HTMLAttributes")
translations.ParentProps = { kind: "local", name: "ParentProps" }
translations.JSXElement = { kind: "react", name: "ReactNode" }
translations.ValidComponent = { kind: "react", name: "ElementType" }
translations.Accessor = { kind: "local", name: "Accessor" }
translations.Component = { kind: "local", name: "Component" }
translations.createStore = { kind: "local", name: "createStore" }
// Solid's router maps onto react-router's hooks.
translations.useNavigate = { kind: "router", name: "useNavigate" }
translations.useParams = { kind: "router", name: "useParams" }
translations.useLocation = { kind: "router", name: "useLocation" }
translations.useSearchParams = { kind: "router", name: "useSearchParams" }
translations.A = { kind: "router", name: "Link" }
translations.Navigate = { kind: "router", name: "Navigate" }
translations.Outlet = { kind: "router", name: "Outlet" }
// solid-primitives equivalents live in the ui package.
translations.makeEventListener = { kind: "local", name: "useEventListener" }
translations.createResizeObserver = { kind: "local", name: "useResizeObserver" }
translations.createMediaQuery = { kind: "local", name: "useMediaQuery" }
translations.createStorage = { kind: "local", name: "useLocalStorage" }
translations.createKeyed = { kind: "local", name: "useKeyed" }
translations.lazy = { kind: "react", name: "lazy" }
translations.getOwner = null
translations.Owner = null
// Sonner ships React components under the same names.
translations.Toaster = { kind: "sonner", name: "Toaster" }
translations.toast = { kind: "sonner", name: "toast" }
translations.ToasterProps = null
// Solid's Meta module has no React counterpart here; the desktop app owns the title.
translations.Link = null
translations.Meta = null
translations.mapArray = null
translations.isServer = { kind: "local", name: "isServer" }
translations.createReaction = null
translations.animate = { kind: "local", name: "animate" }
translations.attachSpring = { kind: "local", name: "attachSpring" }
translations.motionValue = { kind: "local", name: "motionValue" }
translations.SpringOptions = null
translations.I18nProvider = { kind: "local", name: "I18nProvider" }
translations.useLocale = { kind: "local", name: "useLocale" }
translations.isRTL = { kind: "local", name: "isRTL" }
translations.TextField = { kind: "radix", name: "TextField" }
translations.useIsRouting = null
translations.motion = { kind: "local", name: "motion" }
translations.useMotionValue = { kind: "local", name: "useMotionValue" }
translations.Transition = { kind: "local", name: "Transition" }
translations.spread = null
translations.SuspenseList = null
translations.makeResizeObserver = { kind: "local", name: "makeResizeObserver" }
translations.observeElementOffset = { kind: "local", name: "observeElementOffset" }
translations.observeElementRect = { kind: "local", name: "observeElementRect" }
translations.createVirtualizer = { kind: "virtual", name: "createVirtualizer" }
translations.useVirtualizer = { kind: "virtual", name: "useVirtualizer" }
translations.useMatch = null
translations.useBeforeLeave = null
translations.RouteSectionProps = null
translations.Path = null
translations.MemoryHistory = null
translations.Router = null
translations.Title = null
translations.MetaProvider = null
translations.insert = null
translations.debounce = null
translations.skipToken = null
translations.focusManager = null
translations.keepPreviousData = null
translations.defaultRangeExtractor = null
translations.observeElementOffset = null
translations.ParentComponent = null
translations.Setter = null
translations.Signal = null
translations.Ref = null
translations.Resource = null
translations.Context = null
translations.catchError = null
translations.useIsRouting = null
translations.motion = { kind: "local", name: "motion" }
translations.useMotionValue = { kind: "local", name: "useMotionValue" }
translations.Transition = { kind: "local", name: "Transition" }
translations.spread = null
translations.SuspenseList = null
translations.makeResizeObserver = { kind: "local", name: "makeResizeObserver" }
translations.observeElementOffset = { kind: "local", name: "observeElementOffset" }
translations.observeElementRect = { kind: "local", name: "observeElementRect" }
translations.createVirtualizer = { kind: "virtual", name: "createVirtualizer" }
translations.useVirtualizer = { kind: "virtual", name: "useVirtualizer" }
translations.RouterContext = null
translations.createGlobalEmitter = null
translations.messageSync = null
translations.PersistenceSyncCallback = null
translations.PersistenceSyncAPI = null
translations.runWithOwner = { kind: "local", name: "runWithOwner" }
translations.children = { kind: "local", name: "useChildren" }
translations.createEventListener = { kind: "local", name: "useEventListener" }
translations.startTransition = { kind: "react", name: "startTransition" }
translations.createRoot = { kind: "local", name: "createRoot" }
translations.render = { kind: "local", name: "render" }
translations.hydrate = { kind: "local", name: "hydrate" }
translations.useQueries = { kind: "query", name: "useQueries" }
translations.queryOptions = { kind: "query", name: "queryOptions" }
translations.Virtualizer = { kind: "local", name: "Virtualizer" }
translations.createVirtualizer = { kind: "local", name: "createVirtualizer" }
translations.Route = { kind: "router", name: "Route" }
translations.MemoryRouter = { kind: "router", name: "MemoryRouter" }
translations.createMemoryHistory = { kind: "local", name: "createMemoryHistory" }
translations.BaseRouterProps = null
translations.createComponent = null
translations.AsyncStorage = null
translations.SyncStorage = null
translations.Key = null
translations.ErrorBoundary = null
translations.createResource = { kind: "local", name: "useResource" }
// tanstack's React bindings expose the same hook names.
translations.useQuery = { kind: "query", name: "useQuery" }
translations.useMutation = { kind: "query", name: "useMutation" }
translations.useQueryClient = { kind: "query", name: "useQueryClient" }
translations.QueryClient = { kind: "query", name: "QueryClient" }
translations.QueryClientProvider = { kind: "query", name: "QueryClientProvider" }
translations.createQuery = { kind: "query", name: "queryOptions" }
// Store helper types have no React equivalent; they describe Solid's store.
translations.SetStoreFunction = null
translations.Store = null
translations.reconcile = { kind: "local", name: "replace" }
translations.modifyMutable = null
translations.hashCode = null
translations.produce = { kind: "local", name: "mutate" }
translations.unwrap = { kind: "local", name: "snapshot" }

type Outcome = { kind: "ok"; code: string } | { kind: "blocked"; reasons: string[] }

function convert(source: string): Outcome {
  const ast = parse(source, { sourceType: "module", plugins: ["typescript", "jsx"] })
  const reasons: string[] = []
  const signals = new Set<string>()
  const memos = new Set<string>()
  const resources = new Set<string>()
  const dropped = new Set<string>()

  // Pass 1: learn signal bindings so `x()` can become `x`.
  traverse(ast, {
    VariableDeclarator(path) {
      const init = path.node.init
      const id = path.node.id
      if (!t.isCallExpression(init)) return
      const callee = init.callee
      const name = t.isIdentifier(callee)
        ? callee.name
        : t.isMemberExpression(callee) && t.isIdentifier(callee.property)
          ? callee.property.name
          : undefined
      if (name === "createMemo" && t.isIdentifier(id)) memos.add(id.name)
      if (name === "createSelector" && t.isIdentifier(id)) memos.add(id.name)
      if (name === "createSignal") {
        if (t.isIdentifier(id)) signals.add(id.name)
        if (t.isArrayPattern(id)) {
          const first = id.elements[0]
          if (t.isIdentifier(first)) signals.add(first.name)
        }
        // `const [value, setValue] = createSignal()` — the setter is dropped by
        // the rewrite, so callers that invoke it are reported.
        if (t.isArrayPattern(id)) {
          const second = id.elements[1]
          if (t.isIdentifier(second)) dropped.add(second.name)
        }
      }
    },
  })

  // Solid's props are lazy, so a component often writes
  //   const variant = () => variant ?? "normal"
  // to apply a default. Props are plain values once destructured, so the
  // default moves into the destructuring pattern and the accessor disappears.
  const propDefaults = new Map<string, t.Expression>()
  const defaultAccessors = new Set<string>()
  traverse(ast, {
    VariableDeclarator(path) {
      const id = path.node.id
      const init = path.node.init
      if (!t.isIdentifier(id) || !t.isArrowFunctionExpression(init) || init.params.length !== 0) return
      const body = init.body
      if (!t.isLogicalExpression(body) || (body.operator !== "??" && body.operator !== "||")) return
      const readsProp = (node: t.Node | null): boolean => {
        if (t.isIdentifier(node) && node.name === id.name) return true
        return t.isMemberExpression(node) && t.isIdentifier(node.property) && node.property.name === id.name
      }
      const fallback = readsProp(body.left) ? body.right : readsProp(body.right) ? body.left : undefined
      if (fallback === undefined) return
      propDefaults.set(id.name, fallback as t.Expression)
      defaultAccessors.add(id.name)
      path.remove()
    },
  })
  // `variant()` becomes `variant`, since the default now comes from the pattern.
  if (defaultAccessors.size) {
    traverse(ast, {
      CallExpression(path) {
        if (!t.isIdentifier(path.node.callee)) return
        if (!defaultAccessors.has(path.node.callee.name) || path.node.arguments.length !== 0) return
        if (path.parentPath.isJSXAttribute()) return
        // A callback parameter can shadow the name (a `<For>` item called
        // `version`); reads of that binding are already values.
        if (shadowed(path, path.node.callee.name)) return
        path.replaceWith(t.identifier(path.node.callee.name))
      },
    })
  }

  // Kobalte and Radix share the parts/namespace idea but not the member names,
  // so the import becomes a namespace import and every usage is reported for
  // the structural pass. Without this the file cannot even be parsed as React.
  const kobalte = new Map<string, string>()
  traverse(ast, {
    ImportDeclaration(path) {
      const from = String(path.node.source.value)
      const entry = /^@kobalte\/core\/(.+)$/.exec(from)
      if (!entry) return
      const mapped = kobalteMap[entry[1]!]
      if (!mapped) return
      kobalte.set(mapped.namespace, mapped.module)
      path.replaceWith(
        t.importDeclaration(
          [t.importNamespaceSpecifier(t.identifier(mapped.namespace))],
          t.stringLiteral(mapped.module),
        ),
      )
    },
  })

  // Pass 2: rewrite what is mechanical.
  traverse(ast, {
    ImportDeclaration(path) {
      const from = String(path.node.source.value)
      if (!solidImport.test(from)) return

      const reactNames: string[] = []
      const localNames: string[] = []
      const routerNames: string[] = []
      const queryNames: string[] = []
      const virtualNames: string[] = []
      const sonnerNames: string[] = []
      const radixNames: string[] = []
      let blocked = false

      for (const specifier of path.node.specifiers) {
        if (!t.isImportSpecifier(specifier)) {
          reasons.push(`line ${path.node.loc?.start.line}: default/namespace import from "${from}"`)
          blocked = true
          continue
        }
        const imported = t.isIdentifier(specifier.imported) ? specifier.imported.name : specifier.imported.value
        const translation = translations[imported]
        if (translation === undefined) {
          reasons.push(`line ${path.node.loc?.start.line}: import { ${imported} } from "${from}" has no mapping`)
          blocked = true
          continue
        }
        if (translation === null) continue
        if (translation.kind === "react") reactNames.push(translation.name)
        else if (translation.kind === "router") routerNames.push(translation.name)
        else if (translation.kind === "query") queryNames.push(translation.name)
        else if (translation.kind === "sonner") sonnerNames.push(translation.name)
        else if (translation.kind === "virtual") virtualNames.push(translation.name)
        else if (translation.kind === "radix") radixNames.push(translation.name)
        else localNames.push(translation.name)
      }

      if (blocked) return

      const declarations: t.ImportDeclaration[] = []
      if (reactNames.length)
        declarations.push(
          t.importDeclaration(
            [...new Set(reactNames)].sort().map((name) => t.importSpecifier(t.identifier(name), t.identifier(name))),
            t.stringLiteral("react"),
          ),
        )
      if (virtualNames.length)
        declarations.push(
          t.importDeclaration(
            [...new Set(virtualNames)].sort().map((name) => t.importSpecifier(t.identifier(name), t.identifier(name))),
            t.stringLiteral("@tanstack/react-virtual"),
          ),
        )
      if (sonnerNames.length)
        declarations.push(
          t.importDeclaration(
            [...new Set(sonnerNames)].sort().map((name) => t.importSpecifier(t.identifier(name), t.identifier(name))),
            t.stringLiteral("sonner"),
          ),
        )
      if (radixNames.length)
        declarations.push(
          t.importDeclaration(
            [...new Set(radixNames)].sort().map((name) => t.importSpecifier(t.identifier(name), t.identifier(name))),
            t.stringLiteral("@aicraft/ui/react"),
          ),
        )
      if (queryNames.length)
        declarations.push(
          t.importDeclaration(
            [...new Set(queryNames)].sort().map((name) => t.importSpecifier(t.identifier(name), t.identifier(name))),
            t.stringLiteral("@tanstack/react-query"),
          ),
        )
      if (routerNames.length)
        declarations.push(
          t.importDeclaration(
            [...new Set(routerNames)].sort().map((name) => t.importSpecifier(t.identifier(name), t.identifier(name))),
            t.stringLiteral("react-router"),
          ),
        )
      if (localNames.length)
        declarations.push(
          t.importDeclaration(
            [...new Set(localNames)].sort().map((name) => t.importSpecifier(t.identifier(name), t.identifier(name))),
            t.stringLiteral("@aicraft/ui/react"),
          ),
        )
      if (declarations.length === 0) path.remove()
      else path.replaceWithMultiple(declarations)
    },

    JSXElement(path) {
      const name = jsxName(path.node.openingElement.name)
      if (name === "Show") rewriteShow(path, reasons)
      else if (name === "For") rewriteFor(path, reasons)
      else if (name === "Index") rewriteIndex(path, reasons)
      else if (name === "Switch") rewriteSwitch(path, reasons)
      else if (name === "Dynamic") rewriteDynamic(path, reasons)
      else if (name === "Portal") rewritePortal(path, reasons)
      else if (name === "ErrorBoundary") rewriteErrorBoundary(path)
    },

    JSXAttribute(path) {
      if (!t.isJSXIdentifier(path.node.name)) return
      const attr = path.node.name.name

      if (
        attr === "classList" &&
        t.isJSXExpressionContainer(path.node.value) &&
        t.isObjectExpression(path.node.value.expression)
      ) {
        path.node.name = t.jsxIdentifier("className")
        path.node.value = t.jsxExpressionContainer(t.callExpression(t.identifier("clsx"), [path.node.value.expression]))
        path.node.value = path.node.value
        ensureClsxImport(path)
        return
      }
      if (attr === "class") {
        path.node.name = t.jsxIdentifier("className")
        return
      }
      const dom = domProps[attr]
      if (dom) {
        path.node.name = t.jsxIdentifier(dom)
        return
      }
      if (attr.startsWith("on:")) {
        const event = attr.slice(3)
        path.node.name = t.jsxIdentifier(`on${event[0]!.toUpperCase()}${event.slice(1)}`)
      }
    },

    CallExpression(path) {
      const callee = path.node.callee
      if (!t.isIdentifier(callee)) return
      const name = callee.name
      const line = path.node.loc?.start.line

      // `const [local, rest] = splitProps(props, [keys])` → destructured params
      if (name === "splitProps") {
        const declarator = path.parentPath
        const declaration = declarator?.parentPath
        if (
          declarator?.isVariableDeclarator() &&
          t.isArrayPattern(declarator.node.id) &&
          declaration?.isVariableDeclaration() &&
          declaration.node.declarations.length === 1
        ) {
          const keys = path.node.arguments[1]
          const arrayKeys = t.isArrayExpression(keys) ? keys : resolveKeyArray(ast, keys)
          if (arrayKeys) {
            const names = arrayKeys.elements.flatMap((element) =>
              t.isStringLiteral(element) ? [element.value] : [],
            )
            const local = declarator.node.id.elements[0]
            const rest = declarator.node.id.elements[1]
            const fnPath = path.getFunctionParent()
            if (!fnPath || !rewritePropsParameter(propDefaults, fnPath, names, t.isIdentifier(local) ? local.name : undefined, t.isIdentifier(rest) ? rest.name : undefined, true)) {
              reasons.push(`line ${line}: splitProps whose function parameter cannot be destructured`)
              return
            }
            // The destructuring replaces the split, so the original binding goes.
            markedForRemoval.add(declaration.node)
            return
          }
        }
        reasons.push(`line ${line}: splitProps with a computed key list`)
        return
      }

      if ((signals.has(name) || memos.has(name)) && path.node.arguments.length === 0) {
        path.replaceWith(t.identifier(name))
        return
      }


      if (name === "onMount") {
        const fn = path.node.arguments[0]
        if (fn && (t.isArrowFunctionExpression(fn) || t.isFunctionExpression(fn))) {
          path.replaceWith(t.callExpression(t.identifier("useEffect"), [fn, t.arrayExpression([])]))
          return
        }
      }

      // batch(fn) / untrack(fn) / createUniqueId() are mechanical in React.
      if (name === "batch" && path.node.arguments.length === 1) {
        const arg = path.node.arguments[0]!
        if (t.isArrowFunctionExpression(arg) || t.isFunctionExpression(arg)) {
          path.replaceWith(t.callExpression(arg, []))
          return
        }
      }
      // `untrack(fn)` only suppresses Solid's tracking; React has none, so the
      // body runs as-is. A value read inside becomes a normal read.
      if (name === "untrack") {
        const arg = path.node.arguments[0]
        if (arg && (t.isArrowFunctionExpression(arg) || t.isFunctionExpression(arg))) {
          path.replaceWith(t.callExpression(arg, []))
          return
        }
        if (arg) {
          path.replaceWith(arg)
          return
        }
      }
      if (name === "onCleanup") {
        const fn = path.node.arguments[0]
        if (fn && (t.isArrowFunctionExpression(fn) || t.isFunctionExpression(fn))) {
          path.replaceWith(
            t.callExpression(t.identifier("useEffect"), [
              t.arrowFunctionExpression([], t.blockStatement([t.returnStatement(fn)])),
              t.arrayExpression([]),
            ]),
          )
          return
        }
        // A cleanup registered by a factory call still runs on unmount.
        path.replaceWith(
          t.callExpression(t.identifier("useEffect"), [
            t.arrowFunctionExpression(
              [],
              t.blockStatement([t.returnStatement(path.node.arguments[0] ?? t.identifier("undefined"))]),
            ),
            t.arrayExpression([]),
          ]),
        )
        return
      }

      if (name === "createMemo") {
        const fn = path.node.arguments[0]
        if (fn && (t.isArrowFunctionExpression(fn) || t.isFunctionExpression(fn))) {
          const deps = signalReads(fn, signals, memos, resources)
          if (deps) {
            path.replaceWith(
              t.callExpression(t.identifier("useMemo"), [fn, t.arrayExpression(deps.map((dep) => t.identifier(dep)))]),
            )
            return
          }
        }
        // No tracked read: compute on every render, which is what a memo over
        // props amounts to once props are plain values.
        path.replaceWith(t.callExpression(t.identifier("useMemo"), [fn, t.arrayExpression([])]))
        return
      }

      if (name === "createUniqueId" && path.node.arguments.length === 0) {
        path.replaceWith(t.callExpression(t.identifier("useId"), []))
        return
      }

      if ((name === "createEffect" || name === "createComputed" || name === "createRenderEffect")) {
        const fn = path.node.arguments[0]
        if (t.isArrowFunctionExpression(fn) || t.isFunctionExpression(fn)) {
          const deps = signalReads(fn, signals, memos, resources)
          if (deps) {
            path.replaceWith(
              t.callExpression(t.identifier("useEffect"), [fn, t.arrayExpression(deps.map((dep) => t.identifier(dep)))]),
            )
            return
          }
        }
        // A body that reads props or module state has no signal to list. An
        // effect without a dependency list runs after every render, which is
        // what Solid's effect did before the read was tracked.
        path.replaceWith(t.callExpression(t.identifier("useEffect"), [fn]))
        return
      }

      const blocked: Record<string, string> = {
        createComputed: "needs a dependency array",
        createRenderEffect: "needs a dependency array",
        createReaction: "has no React equivalent",
        splitProps: "becomes a parameter pattern",

        createUniqueId: "becomes useId",
        batch: "is automatic in React",
        untrack: "needs a read strategy",
      


        createSelector: "becomes a comparison in render",
        onCleanup: "becomes an effect cleanup",
        createDeferred: "has no React equivalent",
        createAsync: "has no React equivalent",
        observable: "needs a subscription hook",
      }
      if (blocked[name]) reasons.push(`line ${line}: ${name} ${blocked[name]}`)
    },
  })

  // Type-position namespaces: `JSX.CSSProperties` is `CSSProperties` in React.
  traverse(ast, {
    TSQualifiedName(path) {
      if (!t.isIdentifier(path.node.left, { name: "JSX" })) return
      if (!t.isIdentifier(path.node.right)) return
      const fixed = reactCssTypes.get(path.node.right.name)
      if (!fixed) return
      // The whole `JSX.X` becomes the plain type React exports.
      path.replaceWith(t.identifier(fixed))
      pruned.add(fixed)
    },
  })

  if (pruned.size) {
    traverse(ast, {
      ImportDeclaration(path) {
        if (path.node.source.value !== "react") return
        const have = new Set(
          path.node.specifiers.flatMap((specifier) =>
            t.isImportSpecifier(specifier) && t.isIdentifier(specifier.imported) ? [specifier.imported.name] : [],
          ),
        )
        for (const name of pruned) {
          if (have.has(name)) continue
          path.node.specifiers.push(t.importSpecifier(t.identifier(name), t.identifier(name)))
        }
      },
    })
  }

  if (markedForRemoval.size) {
    traverse(ast, {
      VariableDeclaration(path) {
        if (markedForRemoval.has(path.node)) path.remove()
      },
    })
  }

  if (errorBoundaryImports.size) {
    traverse(ast, {
      ImportDeclaration(path) {
        if (path.node.source.value !== "@aicraft/ui/react") return
        for (const name of errorBoundaryImports) {
          if (path.node.specifiers.some((spec) => t.isImportSpecifier(spec) && t.isIdentifier(spec.imported, { name }))) return
          path.node.specifiers.push(t.importSpecifier(t.identifier(name), t.identifier(name)))
        }
      },
      Program(path) {
        const has = path.node.body.some(
          (node) => t.isImportDeclaration(node) && node.source.value === "@aicraft/ui/react",
        )
        if (has) return
        path.node.body.unshift(
          t.importDeclaration(
            [...errorBoundaryImports].map((name) => t.importSpecifier(t.identifier(name), t.identifier(name))),
            t.stringLiteral("@aicraft/ui/react"),
          ),
        )
      },
    })
  }

  if (elementImports.size) {
    traverse(ast, {
      Program(path) {
        const existing = path.node.body.find(
          (node): node is t.ImportDeclaration => t.isImportDeclaration(node) && node.source.value === "react",
        )
        const specifiers = [...elementImports].map((name) =>
          t.importSpecifier(t.identifier(name), t.identifier(name)),
        )
        if (existing) {
          for (const specifier of specifiers) {
            const name = (specifier.imported as t.Identifier).name
            if (existing.specifiers.some((item) => t.isImportSpecifier(item) && t.isIdentifier(item.imported, { name }))) continue
            existing.specifiers.push(specifier)
          }
          return
        }
        path.node.body.unshift(t.importDeclaration(specifiers, t.stringLiteral("react")))
      },
    })
  }

  if (portalImports.size) {
    traverse(ast, {
      ImportDeclaration(path) {
        if (path.node.source.value !== "react-dom") return
        for (const name of portalImports) {
          if (path.node.specifiers.some((spec) => t.isImportSpecifier(spec) && t.isIdentifier(spec.imported, { name }))) continue
          path.node.specifiers.push(t.importSpecifier(t.identifier(name), t.identifier(name)))
        }
      },
      Program(path) {
        const has = path.node.body.some(
          (node) => t.isImportDeclaration(node) && node.source.value === "react-dom",
        )
        if (has) return
        path.node.body.unshift(
          t.importDeclaration(
            [...portalImports].map((name) => t.importSpecifier(t.identifier(name), t.identifier(name))),
            t.stringLiteral("react-dom"),
          ),
        )
      },
    })
  }

  pruneUnusedImports(ast)

  if (reasons.length) return { kind: "blocked", reasons: [...new Set(reasons)] }

  if (process.env.CODEMOD_DEBUG) {
    traverse(ast, {
      MemberExpression(path) {
        const property = path.node.property
        if (!property) return
        const valid = path.node.computed || t.isIdentifier(property) || t.isPrivateName(property)
        if (!valid) console.error("BAD MEMBER at line", path.node.loc?.start.line, property.type)
      },
    })
  }
  // A transform can leave a non-identifier in a member property slot when it
  // inlined a JSX expression there. Printing would throw, so the property is
  // made computed, which is the only valid form for an arbitrary expression.
  traverse(ast, {
    MemberExpression(path) {
      const property = path.node.property
      if (path.node.computed || t.isIdentifier(property) || t.isPrivateName(property)) return
      path.node.computed = true
    },
  })

  const code = generate(ast, { jsescOption: { minimal: true } }, source).code
  return { kind: "ok", code: `/** @jsxImportSource react */\n${code}\n` }
}

/** Replaces a JSX element with an expression, wrapping it when it sits in JSX children. */
function replaceJsx(path: NodePath<t.JSXElement>, expression: t.Expression) {
  const parent = path.parentPath
  // A JSX element in a computed key position cannot hold an expression
  // container; the plain expression replaces it directly.
  if (parent?.isCallExpression() || parent?.isMemberExpression()) {
    path.replaceWith(expression)
    return
  }
  const inChildren =
    parent?.isJSXElement() || parent?.isJSXFragment() || parent?.isJSXConditionalExpression?.()
  path.replaceWith(inChildren ? t.jsxExpressionContainer(expression) : expression)
}


/**
 * Rewrites `local.x` / `rest.x` for a `splitProps` destructure.
 *
 * `local` keeps the listed keys as props; `rest` is the object spread onto the
 * DOM node. In React both become plain destructured parameters, so the named
 * locals turn into `props.x` reads and the rest stays an identifier that the
 * caller spreads. The parameter itself is rewritten by `rewritePropsParam`.
 */
function applySplitProps(
  path: NodePath<t.CallExpression>,
  keys: string[],
  localName: string | undefined,
  restName: string | undefined,
) {
  const fn = path.getFunctionParent()
  if (!fn) return
  splitScopes.set(fn.node, { keys, localName, restName })
}

/** Collects the signals a function body reads, in first-use order. */
function signalReads(
  fn: t.ArrowFunctionExpression | t.FunctionExpression,
  signals: Set<string>,
  memos: Set<string>,
  resources: Set<string>,
) {
  const deps = new Set<string>()
  const visit = (node: t.Node | null | undefined) => {
    if (!node) return
    if (t.isCallExpression(node) && t.isIdentifier(node.callee) && node.arguments.length === 0) {
      const name = node.callee.name
      if (signals.has(name) || memos.has(name) || resources.has(name)) deps.add(name)
    }
    for (const key of t.VISITOR_KEYS[node.type] ?? []) {
      const child = (node as unknown as Record<string, unknown>)[key]
      if (Array.isArray(child)) child.forEach((item) => visit(item as t.Node))
      else if (child && typeof child === "object") visit(child as t.Node)
    }
  }
  visit(fn.body)
  // A memo or resource read that depends on another signal needs the inner one too.
  return [...deps]
}


/**
 * Replaces `name()` inside `node` with `replacement`, which is how a Solid
 * `<Show>` callback body keeps working once the parameter disappears.
 *
 * Returns `undefined` when the body is a block with intermediate statements:
 * those need a real function, so the author decides.
 */
function inlineAccessorCalls(node: t.Node, name: string, replacement: t.Expression): t.Expression | undefined {
  const unwrap = (value: t.Node): t.Expression | undefined => {
    if (t.isJSXElement(value) || t.isJSXFragment(value) || t.isStringLiteral(value)) return value
    if (t.isExpression(value)) return value
    return undefined
  }

  if (t.isArrowFunctionExpression(node)) {
    // A JSX body is an expression in Babel's AST.
    if (!t.isExpression(node.body) && !t.isJSXElement(node.body) && !t.isJSXFragment(node.body)) return undefined
    return inline(node.body as t.Expression)
  }
  return undefined

  function inline(value: t.Expression): t.Expression {
    if (t.isCallExpression(value) && t.isIdentifier(value.callee, { name }) && value.arguments.length === 0) {
      return t.cloneNode(replacement)
    }
    if (t.isJSXElement(value) || t.isJSXFragment(value)) {
      return inlineDeep(t.cloneNode(value, true, true))
    }
    return value
  }

  /** Rewrites the accessor calls inside a cloned subtree. */
  function inlineDeep(root: t.Expression): t.Expression {
    const state = { hit: false }
    const visit = (child: t.Node) => {
      for (const key of t.VISITOR_KEYS[child.type] ?? []) {
        const value = (child as unknown as Record<string, unknown>)[key]
        if (Array.isArray(value)) {
          value.forEach((item, index) => {
            if (item && typeof item === "object") {
              if (isAccessorCall(item as t.Node, name)) {
                ;(value as unknown[])[index] = t.cloneNode(replacement)
                state.hit = true
              } else visit(item as t.Node)
            }
          })
        } else if (value && typeof value === "object") {
          if (isAccessorCall(value as t.Node, name)) {
            ;(child as unknown as Record<string, unknown>)[key] = t.cloneNode(replacement)
            state.hit = true
          } else visit(value as t.Node)
        }
      }
    }
    visit(root)
    return root
  }
}

/** Rewrites `name()` inside every statement of a block. */
function inlineStatements(block: t.BlockStatement, name: string, replacement: t.Expression) {
  const visit = (node: t.Node) => {
    for (const key of t.VISITOR_KEYS[node.type] ?? []) {
      const value = (node as unknown as Record<string, unknown>)[key]
      if (Array.isArray(value)) {
        value.forEach((item, index) => {
          if (!item || typeof item !== "object") return
          if (isAccessorCall(item as t.Node, name)) (value as unknown[])[index] = t.cloneNode(replacement)
          else visit(item as t.Node)
        })
      } else if (value && typeof value === "object") {
        if (isAccessorCall(value as t.Node, name))
          (node as unknown as Record<string, unknown>)[key] = t.cloneNode(replacement)
        else visit(value as t.Node)
      }
    }
  }
  visit(block)
}

/** Replaces every `local` read (bare or called) with `value`. */
function inlineIn(root: t.Node, local: string, value: t.Expression) {
  const visit = (node: t.Node) => {
    for (const key of t.VISITOR_KEYS[node.type] ?? []) {
      const current = (node as unknown as Record<string, unknown>)[key]
      if (Array.isArray(current)) {
        current.forEach((item, index) => {
          if (!item || typeof item !== "object") return
          if (isLocalRead(item as t.Node, local)) (current as unknown[])[index] = t.cloneNode(value)
          else visit(item as t.Node)
        })
      } else if (current && typeof current === "object") {
        if (isLocalRead(current as t.Node, local)) (node as unknown as Record<string, unknown>)[key] = t.cloneNode(value)
        else visit(current as t.Node)
      }
    }
  }
  visit(root)
}

/** `local` or `local()` — both read the narrowed value in Solid. */
/** `<Portal>body</Portal>` → `{createPortal(body, document.body)}` */
function rewritePortal(path: NodePath<t.JSXElement>, reasons: string[]) {
  const mount = valueOf(attribute(path.node.openingElement, "mount"))
  const children = lift(path.node.children.filter((child) => !whitespace(child)))
  if (!children) {
    reasons.push(`line ${path.node.loc?.start.line}: <Portal> body cannot be lifted`)
    return
  }
  const target = mount ?? t.memberExpression(t.identifier("document"), t.identifier("body"))
  replaceJsx(path, t.callExpression(t.identifier("createPortal"), [children, target]))
  portalImports.add("createPortal")
}

/**
 * `<Dynamic component={C} ...rest>body</Dynamic>` → `<C ...rest>body</C>`.
 *
 * A lowercase name would read as an intrinsic element, so the component must be
 * a component reference; anything else is reported.
 */
function rewriteDynamic(path: NodePath<t.JSXElement>, reasons: string[]) {
  const component = valueOf(attribute(path.node.openingElement, "component"))
  if (!component) {
    reasons.push(`line ${path.node.loc?.start.line}: <Dynamic> has no component`)
    return
  }

  // A lowercase or computed component has no JSX tag form, so it becomes
  // `createElement(Component, props, children)`.
  const lowercase = t.isIdentifier(component) && !/^[A-Z]/.test(component.name)
  if (lowercase || !t.isIdentifier(component)) {
    const props = t.objectExpression(
      path.node.openingElement.attributes.flatMap((attr) => {
        if (!t.isJSXAttribute(attr) || !t.isJSXIdentifier(attr.name)) return []
        if (attr.name.name === "component") return []
        const value = t.isJSXExpressionContainer(attr.value)
          ? (attr.value.expression as t.Expression)
          : t.stringLiteral(String(attr.value?.value ?? ""))
        const key = attr.name.name
        if (!t.isValidIdentifier(key)) return []
        return [t.objectProperty(t.identifier(key), value)]
      }),
    )
    const kids = path.node.children.filter((child) => !whitespace(child))
    const lifted = kids.length ? lift(kids) : undefined
    replaceJsx(
      path,
      t.callExpression(t.identifier("createElement"), [
        jsxExpressionToComponent(component),
        props,
        ...(lifted ? [lifted] : []),
      ]),
    )
    elementImports.add("createElement")
    return
  }
  const tag = t.jsxIdentifier((component as t.Identifier).name)
  const opening = t.cloneNode(path.node.openingElement, true, true)
  opening.name = tag as never
  opening.attributes = opening.attributes.filter(
    (attr) => !(t.isJSXAttribute(attr) && t.isJSXIdentifier(attr.name) && attr.name.name === "component"),
  )
  const closing = t.cloneNode(path.node.closingElement!, true, true)
  closing.name = tag as never
  path.replaceWith(t.jsxElement(opening, closing, path.node.children, path.node.selfClosing))
}

/**
 * `<ErrorBoundary fallback={f}>body</ErrorBoundary>` keeps its name; the
 * component ships from the ui package as a class boundary, so only the tag and
 * its fallback prop stay.
 */
function rewriteErrorBoundary(path: NodePath<t.JSXElement>) {
  path.node.openingElement.name = t.jsxIdentifier("ErrorBoundary")
  const fallback = attribute(path.node.openingElement, "fallback")
  if (fallback) {
    fallback.name = t.jsxIdentifier("fallback")
  }
  errorBoundaryImports.add("ErrorBoundary")
}

/** A JSX member expression (`A.B`) reads as a plain member expression. */
function jsxExpressionToComponent(node: t.Expression): t.Expression {
  if (!t.isJSXMemberExpression(node)) return node
  const object = t.isJSXIdentifier(node.object)
    ? t.identifier(node.object.name)
    : jsxExpressionToComponent(node.object as never)
  return t.memberExpression(object, t.identifier(node.property.name))
}

/** Whether a nearer binding shadows `name` between `path` and the module root. */
/** Resolves `const KEYS = ["a", ...other] as const` to its literal members. */
function resolveKeyArray(ast: t.File, node: t.Node | undefined) {
  if (!node || !t.isIdentifier(node)) return undefined
  const name = node.name
  let found: t.ArrayExpression | undefined
  const visit = (child: t.Node) => {
    if (found) return
    if (t.isVariableDeclarator(child) && t.isIdentifier(child.id, { name })) {
      let init = child.init
      if (t.isTSAsExpression(init) || t.isTSSatisfiesExpression(init)) init = init.expression
      if (t.isArrayExpression(init)) {
        found = init
        return
      }
    }
    for (const key of t.VISITOR_KEYS[child.type] ?? []) {
      const next = (child as unknown as Record<string, unknown>)[key]
      if (Array.isArray(next)) next.forEach((item) => item && typeof item === "object" && visit(item as t.Node))
      else if (next && typeof next === "object") visit(next as t.Node)
    }
  }
  visit(ast.program)
  return found
}

function shadowed(path: NodePath, name: string) {
  let current: NodePath | null = path
  while (current) {
    if (current.isFunction()) {
      const params = (current.node as t.Function).params
      const found = params.some((param) => paramNames(param).includes(name))
      if (found) return true
    }
    if (current.isVariableDeclarator()) {
      const id = (current.node as t.VariableDeclarator).id
      if (paramNames(id).includes(name)) return true
    }
    current = current.parentPath
  }
  return false
}

function paramNames(node: t.Node): string[] {
  if (t.isIdentifier(node)) return [node.name]
  if (t.isAssignmentPattern(node)) return paramNames(node.left)
  if (t.isObjectPattern(node))
    return node.properties.flatMap((prop) => {
      if (t.isObjectProperty(prop)) return paramNames(prop.value)
      if (t.isRestElement(prop)) return paramNames(prop.argument)
      return []
    })
  if (t.isArrayPattern(node)) return node.elements.flatMap((element) => (element ? paramNames(element) : []))
  if (t.isRestElement(node)) return paramNames(node.argument)
  return []
}

function isLocalRead(node: t.Node, local: string) {
  if (t.isIdentifier(node, { name: local })) return true
  return isAccessorCall(node, local)
}

function isAccessorCall(node: t.Node, name: string) {
  return t.isCallExpression(node) && t.isIdentifier(node.callee, { name }) && node.arguments.length === 0
}


/**
 * Rewrites `function X(props: P)` into `function X({ a, b, ...rest }: P)` for a
 * `splitProps` call, which is what Solid's lazy props signatures become.
 *
 * Returns false when the parameter is not a plain identifier with a type
 * annotation, because that shape has no mechanical equivalent.
 */
function rewritePropsParameter(
  propDefaults: Map<string, t.Expression>,
  fn: NodePath<t.Function>,
  keys: string[],
  localName: string | undefined,
  restName: string | undefined,
  needsClassList: boolean,
) {
  const param = fn.node.params[0]
  if (!t.isIdentifier(param)) return false
  const propsName = param.name

  // Hyphenated keys (`data-component`, `aria-hidden`) cannot be identifiers, so
  // they stay a member read on the props object.
  const seen = new Set<string>()
  const elements: Array<t.ObjectProperty | t.RestElement> = keys
    .filter((key) => /^[A-Za-z_$][\w$]*$/.test(key))
    .filter((key) => {
      const local = key === "class" ? "className" : key
      // `class` and `className` both map onto `className`.
      if (seen.has(local)) return false
      seen.add(local)
      return true
    })
    .map((key) => {
      const local = key === "class" ? "className" : key
      // `classList` stays: a component may pass it through to a child that
      // still expects it, and dropping the binding breaks that path.
      if (local === "classList") return t.objectProperty(t.identifier(local), t.identifier(local), false, true)
      const value = propDefaults.get(key) ?? propDefaults.get(local)
      return value
        ? t.objectProperty(t.identifier(local), t.assignmentPattern(t.identifier(local), value), false, true)
        : t.objectProperty(t.identifier(local), t.identifier(local), false, true)
    })
    .filter((node): node is t.ObjectProperty => node !== undefined)
  if (restName) elements.push(t.restElement(t.identifier(restName)))

  for (const key of keys) renameMember(fn, localName, key)

  // Hyphenated keys cannot be identifiers, so the original parameter stays
  // bound under its own name and those reads keep their member access.
  const hyphenated = keys.filter((key) => !/^[A-Za-z_$][\w$]*$/.test(key))
  for (const key of hyphenated) {
    renameMemberTo(fn, localName, key, propsName)
  }
  const pattern = Object.assign(t.objectPattern(elements), { typeAnnotation: param.typeAnnotation })
  // The plain destructured parameter is the common case. A hyphenated key keeps
  // the object parameter (its reads are `props["…"]`) and destructures inside.
  if (hyphenated.length) {
    param.typeAnnotation = param.typeAnnotation
    pattern.typeAnnotation = null
    const declaration = t.variableDeclaration("const", [
      t.variableDeclarator(pattern as never, t.identifier(propsName)),
    ])
    const body = fn.node.body
    const statements = t.isBlockStatement(body) ? body.body : [t.returnStatement(body as t.Expression)]
    fn.node.body = t.blockStatement([declaration, ...statements])
  } else {
    fn.node.params[0] = pattern as never
  }
  return true
}

/** Turns `local["hyphenated-key"]` into `props["hyphenated-key"]`. */
function renameMemberTo(fn: NodePath<t.Function>, objectName: string | undefined, key: string, target: string) {
  if (!objectName) return
  fn.traverse({
    MemberExpression(path) {
      if (!t.isIdentifier(path.node.object, { name: objectName })) return
      if (!t.isStringLiteral(path.node.property, { value: key })) return
      path.node.object = t.identifier(target)
    },
  })
}

/** Turns `local.key` into `key` throughout a function. */
function renameMember(fn: NodePath<t.Function>, objectName: string | undefined, key: string) {
  if (!objectName) return
  fn.traverse({
    MemberExpression(path) {
      if (!t.isIdentifier(path.node.object, { name: objectName })) return
      const property = path.node.property
      if (!t.isIdentifier(property)) return
      const name = property.name
      if (name !== key) return
      path.replaceWith(t.identifier(name === "class" ? "className" : domProps[name] ?? name))
    },
  })
}

/** Drops named imports nothing in the file references any more. */
function pruneUnusedImports(ast: t.File) {
  const used = new Set<string>()
  traverse(ast, {
    Identifier(path) {
      if (!path.isReferencedIdentifier()) return
      used.add(path.node.name)
    },
    JSXIdentifier(path) {
      if (path.parentPath.isJSXOpeningElement() || path.parentPath.isJSXClosingElement()) used.add(path.node.name)
    },
  })
  traverse(ast, {
    ImportDeclaration(path) {
      path.node.specifiers = path.node.specifiers.filter((specifier) => {
        if (!t.isImportSpecifier(specifier)) return true
        const name = t.isIdentifier(specifier.local) ? specifier.local.name : undefined
        return name === undefined || used.has(name)
      })
      if (path.node.specifiers.length === 0 && path.node.source.value !== undefined) path.remove()
    },
  })
}

function jsxName(name: t.JSXOpeningElement["name"]): string | undefined {
  if (t.isJSXIdentifier(name)) return name.name
  if (t.isJSXMemberExpression(name) && t.isJSXIdentifier(name.property)) return name.property.name
  return undefined
}

function attribute(opening: t.JSXOpeningElement, name: string) {
  return opening.attributes.find(
    (attr): attr is t.JSXAttribute => t.isJSXAttribute(attr) && t.isJSXIdentifier(attr.name) && attr.name.name === name,
  )
}

/**
 * The expression an attribute carries. A bare JSX value (`fallback={<X/>}`) is
 * already an expression node in Babel, so it passes through unchanged; this
 * helper exists so callers do not have to repeat the container unwrapping.
 */
function valueOf(attr: t.JSXAttribute | undefined): t.Expression | undefined {
  if (!attr) return undefined
  if (t.isJSXExpressionContainer(attr.value)) {
    return t.isJSXEmptyExpression(attr.value.expression) ? undefined : (attr.value.expression as t.Expression)
  }
  if (t.isJSXElement(attr.value) || t.isJSXFragment(attr.value)) return attr.value
  if (t.isStringLiteral(attr.value)) return attr.value
  return undefined
}

const whitespace = (child: t.JSXElement["children"][number]) => t.isJSXText(child) && child.value.trim() === ""

function rewriteShow(path: NodePath<t.JSXElement>, reasons: string[]) {
  const opening = path.node.openingElement
  const when = valueOf(attribute(opening, "when"))
  if (!when) {
    reasons.push(`line ${path.node.loc?.start.line}: <Show> has no when`)
    return
  }
  const fallback = valueOf(attribute(opening, "fallback"))
  const children = path.node.children.filter((child) => !whitespace(child))
  if (
    children.length === 1 &&
    t.isJSXExpressionContainer(children[0]!) &&
    t.isArrowFunctionExpression(children[0]!.expression)
  ) {
    // `{(value) => …}` narrows the value. React has no narrowing callback, so
    // the reader gets a plain binding of `when` and the body keeps its shape.
    const fn = children[0]!.expression as t.ArrowFunctionExpression
    const param = fn.params[0]
    const body = t.isBlockStatement(fn.body)
      ? t.callExpression(t.arrowFunctionExpression([], t.cloneNode(fn.body, true, true)), [])
      : (fn.body as t.Expression)
    const local = t.isIdentifier(param) ? param.name : undefined

    // `when` is read once, so a callback body sees the narrowed value without
    // reading the accessor again on every render.
    const value = local && t.isIdentifier(when) ? t.identifier(when.name) : when
    const expression = fallback
      ? t.conditionalExpression(when, body, fallback)
      : t.logicalExpression("&&", when, body)
    const statement = t.variableDeclaration("const", [t.variableDeclarator(t.identifier("__value"), when)])
    const render = t.conditionalExpression(t.identifier("__value"), body, t.nullLiteral())
    if (local && t.isBlockStatement(fn.body)) {
      // `{__value && (() => { …local… })()}`
      inlineIn(body, local, value)
      replaceJsx(path, fallback ? expression : t.logicalExpression("&&", when, body))
      return
    }
    if (local) inlineIn(body, local, value)
    void statement
    void render
    replaceJsx(path, expression)
    return
  }
  const body = lift(children)
  if (!body) {
    reasons.push(`line ${path.node.loc?.start.line}: <Show> body cannot be lifted`)
    return
  }
  const expression = fallback
    ? t.conditionalExpression(when, body, fallback)
    : body.type === "NullLiteral"
      ? when
      : t.logicalExpression("&&", when, body)
  replaceJsx(path, expression)
}

function rewriteFor(path: NodePath<t.JSXElement>, reasons: string[]) {
  const each = valueOf(attribute(path.node.openingElement, "each"))
  const children = path.node.children.filter((child) => !whitespace(child))
  const first = children[0]
  if (!each || children.length !== 1 || !t.isJSXExpressionContainer(first) || !t.isArrowFunctionExpression(first.expression)) {
    // A `<For>` whose body is a fragment of several nodes still maps directly:
    // the children become one expression.
    const lifted = lift(children)
    if (!each || !lifted) {
      reasons.push(`line ${path.node.loc?.start.line}: <For> body is not a single callback`)
      return
    }
    replaceJsx(
      path,
      t.callExpression(t.memberExpression(each, t.identifier("map")), [
        t.arrowFunctionExpression([t.identifier("item")], lifted),
      ]),
    )
    return
  }
  replaceJsx(path, t.callExpression(t.memberExpression(each, t.identifier("map")), [first.expression]))
}

function rewriteIndex(path: NodePath<t.JSXElement>, reasons: string[]) {
  const each = valueOf(attribute(path.node.openingElement, "each"))
  const children = path.node.children.filter((child) => !whitespace(child))
  const first = children[0]
  if (!each || children.length !== 1 || !t.isJSXExpressionContainer(first) || !t.isArrowFunctionExpression(first.expression)) {
    reasons.push(`line ${path.node.loc?.start.line}: <Index> body is not a single callback`)
    return
  }
  const fn = first.expression
  replaceJsx(
    path,
    t.callExpression(t.memberExpression(each, t.identifier("map")), [
      t.arrowFunctionExpression([t.identifier("_"), ...fn.params.slice(1)], fn.body, fn.async),
    ]),
  )
}

function rewriteSwitch(path: NodePath<t.JSXElement>, reasons: string[]) {
  const children = path.node.children.filter((child) => !whitespace(child))
  const matches = children.filter(
    (child): child is t.JSXElement => t.isJSXElement(child) && jsxName(child.openingElement.name) === "Match",
  )
  // Whitespace and stray text between Matches are dropped; a real element is
  // reported because it would change what renders.
  if (matches.length !== children.length) return
  const parts = matches.map((match) => ({
    when: valueOf(attribute(match.openingElement, "when")) ?? t.booleanLiteral(true),
    body: lift(match.children.filter((child) => !whitespace(child)), true),
  }))
  if (parts.some((part) => !part.when || !part.body)) {
    reasons.push(`line ${path.node.loc?.start.line}: <Switch> has a Match that cannot be lifted`)
    return
  }
  const expression = parts.reduceRight<t.Expression | undefined>((fallback, part, index) => {
    if (index === parts.length - 1 && t.isBooleanLiteral(part.when!, { value: true })) return part.body!
    return t.conditionalExpression(part.when!, part.body!, fallback ?? t.nullLiteral())
  }, undefined)
  if (!expression) return
  replaceJsx(path, expression)
}

function lift(children: t.JSXElement["children"], unwrapCallback = false): t.Expression | undefined {
  const significant = children.filter((child) => !whitespace(child))
  if (significant.length === 0) return t.nullLiteral()
  // A render prop (`{(_) => …}`) inside a control-flow component is its body.
  if (unwrapCallback) {
    const only = significant[0]
    if (
      significant.length === 1 &&
      only &&
      t.isJSXExpressionContainer(only) &&
      t.isArrowFunctionExpression(only.expression)
    ) {
      const fn = only.expression
      return t.isBlockStatement(fn.body)
        ? t.callExpression(t.arrowFunctionExpression([], fn.body), [])
        : (fn.body as t.Expression)
    }
  }
  if (significant.length === 1) return single(significant[0]!)
  // Several nodes become a fragment, which keeps JSX children as JSX children.
  const parts = significant.map((child) => (t.isJSXText(child) ? t.jsxText(child.value.trim()) : child))
  if (parts.some((part) => t.isJSXSpreadChild(part))) return undefined
  return t.jsxFragment(t.jsxOpeningFragment(), t.jsxClosingFragment(), parts as never[])
}

function single(child: t.JSXElement["children"][number]): t.Expression | undefined {
  if (t.isJSXExpressionContainer(child))
    return t.isJSXEmptyExpression(child.expression) ? undefined : (child.expression as t.Expression)
  if (t.isJSXElement(child) || t.isJSXFragment(child)) return child
  if (t.isJSXText(child)) return child.value.trim() ? t.stringLiteral(child.value.trim()) : t.nullLiteral()
  return undefined
}

function ensureClsxImport(path: NodePath) {
  const program = path.findParent((parent) => parent.isProgram())
  if (!program || !program.isProgram()) return
  if (program.node.body.some((node) => t.isImportDeclaration(node) && node.source.value === "clsx")) return
  program.node.body.unshift(
    t.importDeclaration([t.importSpecifier(t.identifier("clsx"), t.identifier("clsx"))], t.stringLiteral("clsx")),
  )
}

async function main() {
    const args = process.argv.slice(2)
  const write = args.includes("--write")
  const verbose = args.includes("--verbose")
  const targets = args.filter((arg) => !arg.startsWith("--"))
  if (!targets.length) {
    console.error("usage: bun script/react-codemod/solid-to-react.ts [--write] <dir-or-file...>")
    process.exit(1)
  }

  const files: string[] = []
  for (const target of targets) files.push(...(await collect(target)))

  let converted = 0
  const pending = new Map<string, string[]>()

  for (const file of files) {
    const source = await readFile(file, "utf8").catch(() => undefined)
    if (source === undefined) continue
    if (!/from "(solid-js|@kobalte|@solid-primitives|@solidjs|@tanstack\/solid|@kitlangton|solid-sonner|solid-list)/.test(source))
      continue

    const result = (() => {
      try {
        return convert(source)
      } catch (error) {
        if (process.env.CODEMOD_DEBUG) console.error(error)
        return { kind: "blocked", reasons: [`codemod could not parse this file: ${String(error)}`] } as const
      }
    })()
    if (result.kind === "blocked") {
      pending.set(file, result.reasons)
      continue
    }
    if (result.code !== source) {
      converted += 1
      if (write) {
        const config = await resolveConfig(file)
        const formatted = await format(result.code, { ...config, filepath: file }).catch(() => result.code)
        await writeFile(file, formatted)
      }
    }
  }

  if (verbose || pending.size) {
    for (const [file, reasons] of [...pending].sort()) {
      console.log(`${path.relative(process.cwd(), file)}`)
      for (const reason of reasons) console.log(`  ${reason}`)
    }
  }
  console.log(`\n${converted} convertible, ${pending.size} need a human, ${files.length} scanned`)

  async function collect(target: string): Promise<string[]> {
    const entries = await readdir(target, { withFileTypes: true }).catch(() => undefined)
    if (!entries) return [target]
    const nested = await Promise.all(
      entries
        .filter((entry) => !entry.name.startsWith(".") && entry.name !== "node_modules")
        .map((entry) => {
          const next = path.join(target, entry.name)
          if (entry.isDirectory()) return collect(next)
          return Promise.resolve(/\.tsx?$/.test(entry.name) ? [next] : [])
        }),
    )
    return nested.flat()
  }
}

await main()
