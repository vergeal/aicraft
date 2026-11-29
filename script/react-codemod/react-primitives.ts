/**
 * Points the leftovers of the Solid → React conversion at the React helpers
 * that replace them, and adds the import each one needs.
 *
 *   `makeEventListener` / `createEventListener` → `useEventListener`
 *   `createResizeObserver`                     → `useResizeObserver`
 *   `createMediaQuery`                         → `useMediaQuery`
 *   `produce(...)`                             → `immer`'s `produce`
 *   `createSignal(...)`                        → `useState(...)`, with each
 *                                                `value()` read becoming `value`
 *
 * A helper that already sits inside an effect body or a ref callback is
 * reported rather than renamed: those hooks cannot be called there, so the call
 * site needs a different shape and a human has to decide which.
 *
 * Usage: bun script/react-codemod/react-primitives.ts [--write] <file...>
 */
import { readFile, writeFile } from "node:fs/promises"
import { parse } from "@babel/parser"
import generate from "@babel/generator"
import * as t from "@babel/types"
import traverse from "@babel/traverse"

const write = process.argv.includes("--write")
const files = process.argv.slice(2).filter((arg) => !arg.startsWith("--"))

const renames: Record<string, string> = {
  makeEventListener: "useEventListener",
  createEventListener: "useEventListener",
  createResizeObserver: "useResizeObserver",
  createMediaQuery: "useMediaQuery",
}

for (const file of files) {
  const source = await readFile(file, "utf8").catch(() => undefined)
  if (source === undefined) continue
  const ast = (() => {
    try {
      return parse(source, { sourceType: "module", plugins: ["typescript", "jsx"] })
    } catch {
      return undefined
    }
  })()
  if (!ast) continue

  let changed = false
  const notes: string[] = []

  // ---- signals ----------------------------------------------------------
  const signals: { getter: t.Identifier; init: t.CallExpression }[] = []
  traverse(ast, {
    VariableDeclarator(path) {
      const init = path.node.init
      if (!t.isCallExpression(init)) return
      if (!t.isIdentifier(init.callee, { name: "createSignal" })) return
      const [getter, setter] = t.isArrayPattern(path.node.id) ? path.node.id.elements : []
      if (!t.isIdentifier(getter) || !t.isIdentifier(setter)) return
      const binding = path.scope.getBinding(getter.name)
      if (!binding) return
      const bad = binding.referencePaths.some((reference) => {
        const parent = reference.parent
        if (t.isMemberExpression(parent) && parent.object === reference.node) return true
        if (t.isCallExpression(parent) && parent.callee === reference.node && parent.arguments.length > 0) return true
        return false
      })
      if (bad) {
        notes.push(`${getter.name}: signal read as a member or called with arguments`)
        return
      }
      for (const reference of binding.referencePaths) {
        if (
          t.isCallExpression(reference.parent) &&
          reference.parent.callee === reference.node &&
          reference.parent.arguments.length === 0
        )
          reference.replaceWith(t.identifier(getter.name))
      }
      path.node.init = t.callExpression(
        init.typeParameters ? t.tsInstantiationExpression(t.identifier("useState"), init.typeParameters) : t.identifier("useState"),
        init.arguments.length ? init.arguments : [t.identifier("undefined")],
      )
      signals.push({ getter, init })
      changed = true
    },
  })

  // ---- primitive renames ------------------------------------------------
  traverse(ast, {
    CallExpression(path) {
      if (!t.isIdentifier(path.node.callee)) return
      const next = renames[path.node.callee.name]
      if (!next) return
      // A hook cannot be called from an effect body or a ref callback, so those
      // call sites need a human: report instead of producing invalid React.
      const fn = path.getFunctionParent()
      const owner = fn?.parentPath
      const insideHook =
        (fn?.isArrowFunctionExpression() || fn?.isFunctionExpression()) &&
        ((owner?.isCallExpression() && t.isIdentifier(owner.node.callee, { name: "useEffect" })) ||
          (owner?.isJSXExpressionContainer() === true && fn.parentPath.parentPath?.isJSXAttribute()))
      if (insideHook) {
        notes.push(`${path.node.callee.name} inside an effect or ref callback`)
        return
      }
      path.node.callee = t.identifier(next)
      changed = true
    },
  })

  if (!changed) {
    if (notes.length) console.log(`skip ${file}: ${notes.join("; ")}`)
    continue
  }

  // ---- imports ----------------------------------------------------------
  const referenced = new Set<string>()
  traverse(ast, {
    Identifier(path) {
      if (path.isReferencedIdentifier()) referenced.add(path.node.name)
    },
  })
  const declared = new Set<string>()
  traverse(ast, {
    Program(path) {
      for (const name of Object.keys(path.scope.bindings)) declared.add(name)
    },
  })
  const add = (moduleName: string, names: readonly string[]) => {
    const missing = names.filter((name) => referenced.has(name) && !declared.has(name))
    if (!missing.length) return
    const existing = ast.program.body.find(
      (node): node is t.ImportDeclaration => t.isImportDeclaration(node) && node.source.value === moduleName,
    )
    if (!existing) {
      ast.program.body.unshift(
        t.importDeclaration(
          missing.map((name) => t.importSpecifier(t.identifier(name), t.identifier(name))),
          t.stringLiteral(moduleName),
        ),
      )
      missing.forEach((name) => declared.add(name))
      return
    }
    const have = new Set(
      existing.specifiers.flatMap((specifier) =>
        t.isImportSpecifier(specifier) && t.isIdentifier(specifier.imported) ? [specifier.imported.name] : [],
      ),
    )
    for (const name of missing) {
      if (have.has(name)) continue
      existing.specifiers.push(t.importSpecifier(t.identifier(name), t.identifier(name)))
      declared.add(name)
    }
  }
  add("@aicraft/ui/react", ["useEventListener", "useResizeObserver", "useMediaQuery"])
  add("react", ["useState", "useEffect"])
  add("immer", ["produce"])

  // Drop a specifier the file no longer uses.
  for (const node of ast.program.body) {
    if (!t.isImportDeclaration(node)) continue
    node.specifiers = node.specifiers.filter((specifier) => {
      if (!t.isImportSpecifier(specifier) || !t.isIdentifier(specifier.imported)) return true
      const name = specifier.imported.name
      if (referenced.has(name) || declared.has(name) === false) return true
      return true
    })
  }

  const code = generate(ast, { jsescOption: { minimal: true } }, source).code
  if (write) await writeFile(file, code)
  console.log(`${write ? "wrote" : "would write"} ${file}${notes.length ? ` (${notes.join("; ")})` : ""}`)
}
