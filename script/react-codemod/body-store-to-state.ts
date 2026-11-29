/**
 * Converts a component-body object store to `useState` with an AST pass.
 *
 * `const store = createStore<T>(init)` inside a function is Solid's store in a
 * body React re-runs: it is rebuilt every render, so nothing outside the
 * component can read it and a write never repaints. The React shape is
 * `useState`, and Solid's store idioms have exact counterparts:
 *
 *   `store.a`                          → `store.a`      (unchanged: it is a value)
 *   `mutate(store, (d) => { … })`      → `setStore((prev) => produce(prev, (d) => { … }))`
 *   `setStore("a", v)`                 → `setStore((prev) => produce(prev, (d) => { d.a = v }))`
 *   `setStore({ a, b })`               → `setStore((prev) => produce(prev, (d) => { Object.assign(d, { a, b }) }))`
 *
 * `produce` returns the same object when the recipe changes nothing, so React
 * skips the re-render exactly as Solid's store did. The recipe is never read,
 * which is what makes this pass provable.
 *
 * A module-level store is the legitimate external store (architecture rule 8)
 * and is left alone.
 *
 * Usage: bun script/react-codemod/body-store-to-state.ts [--write] <file...>
 */
import { readFile, writeFile } from "node:fs/promises"
import { parse } from "@babel/parser"
import generate from "@babel/generator"
import * as t from "@babel/types"
import traverse, { type NodePath } from "@babel/traverse"

const write = process.argv.includes("--write")
const files = process.argv.slice(2).filter((arg) => !arg.startsWith("--"))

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

  const candidates: { path: NodePath<t.VariableDeclarator>; id: t.Identifier; init: t.CallExpression; setter?: t.Identifier }[] = []
  traverse(ast, {
    VariableDeclarator(path) {
      const init = path.node.init
      if (!t.isCallExpression(init)) return
      if (!t.isIdentifier(init.callee, { name: "createStore" })) return
      if (init.arguments.length !== 1) return
      if (!path.getFunctionParent()) return
      if (t.isArrayPattern(path.node.id)) {
        const [id, setter] = path.node.id.elements
        if (!t.isIdentifier(id) || !t.isIdentifier(setter)) return
        candidates.push({ path, id, init, setter })
        return
      }
      if (!t.isIdentifier(path.node.id)) return
      candidates.push({ path, id: path.node.id, init })
    },
  })

  if (process.env.TRACE) console.log(file, "candidates", candidates.length)
  for (const { path, id, init } of candidates) {
    const binding = path.scope.getBinding(id.name)
    if (!binding) continue

    // A store reached as a value (passed to a hook, spread) cannot become a
    // plain object without changing the reader.
    const passed = binding.referencePaths.some((reference) => {
      const parent = reference.parent
      if (t.isMemberExpression(parent) && parent.object === reference.node) return false
      if (
        t.isCallExpression(parent) &&
        parent.arguments[0] === reference.node &&
        t.isIdentifier(parent.callee, { name: "mutate" })
      )
        return false
      return true
    })
    if (passed) {
      notes.push(`${id.name}: used as a value (${binding.referencePaths.map((r) => r.parent.type).join(",")})`)
      continue
    }
    changed = true
  }

  if (changed) {
    // Apply the rewrite in a second pass over the same declarations, after the
    // first pass has decided every candidate is convertible.
    for (const candidate of candidates) {
      const { path, id, init } = candidate
      const binding = path.scope.getBinding(id.name)
      if (!binding) continue
      if (
        binding.referencePaths.some((reference) => {
          const parent = reference.parent
          if (t.isMemberExpression(parent) && parent.object === reference.node) return false
          if (
            t.isCallExpression(parent) &&
            parent.arguments[0] === reference.node &&
            t.isIdentifier(parent.callee, { name: "mutate" })
          )
            return false
          return true
        })
      ) {
        notes.push(`${id.name}: skipped in pass 2`)
        continue
      }

      const setter = candidate.setter ?? t.identifier(`set${id.name[0].toUpperCase()}${id.name.slice(1)}`)
      // Collect the write sites while scope information is still valid, and
      // rewrite them before touching the declaration: replacing the declarator
      // rebuilds the scope, which invalidates paths collected from it.
      const calls = findCalls(ast, id.name, setter)
      for (const call of calls) {
        const prev = t.identifier("__prev")
        const draft = t.identifier("__d")
        const args = call.node.arguments as t.Expression[]
        // `mutate(store, recipe)` — the recipe already is the mutation.
        if (t.isIdentifier(call.node.callee, { name: "mutate" })) {
          const recipe = args[1]
          if (!t.isExpression(recipe)) continue
          call.replaceWith(
            t.callExpression(t.cloneNode(setter, true), [
              t.arrowFunctionExpression(
                [prev],
                t.callExpression(t.identifier("produce"), [t.cloneNode(prev, true), recipe]),
              ),
            ]),
          )
          continue
        }
        const recipe =
          t.isObjectExpression(args[0]) && args.length === 1
            ? t.callExpression(t.memberExpression(t.identifier("Object"), t.identifier("assign")), [draft, args[0]])
            : (() => {
                const key = (args[0] as t.StringLiteral).value
                const raw = args[1] ?? t.identifier("undefined")
                const read = t.memberExpression(t.cloneNode(draft, true), t.stringLiteral(key), true)
                // A function value reads the previous slot: Solid's `(current) => next`.
                const value =
                  t.isArrowFunctionExpression(raw) || t.isFunctionExpression(raw)
                    ? t.callExpression(raw, [t.cloneNode(read, true)])
                    : raw
                return t.assignmentExpression("=", t.memberExpression(t.cloneNode(draft, true), t.stringLiteral(key), true), value)
              })()
        const next = t.callExpression(t.cloneNode(setter, true), [
          t.arrowFunctionExpression(
            [prev],
            t.callExpression(t.identifier("produce"), [
              t.cloneNode(prev, true),
              t.arrowFunctionExpression([draft], t.blockStatement([t.expressionStatement(recipe)])),
            ]),
          ),
        ])
        call.replaceWith(next)
      }

      // Keep the store's explicit type arguments: the initializer alone often
      // widens (`title: ""` would make the slot `string`), and an optional
      // field that starts undefined would drop out of the type entirely.
      path.node.id = t.arrayPattern([id, setter])
      path.node.init = t.callExpression(
        init.typeParameters ? t.tsInstantiationExpression(t.identifier("useState"), init.typeParameters) : t.identifier("useState"),
        init.arguments,
      )
    }
  }

  if (!changed) {
    if (notes.length) console.log(`skip ${file}: ${notes.join("; ")}`)
    continue
  }

  // imports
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
  const ensure = (moduleName: string, name: string) => {
    if (!referenced.has(name) || declared.has(name)) return
    const existing = ast.program.body.find(
      (node): node is t.ImportDeclaration => t.isImportDeclaration(node) && node.source.value === moduleName,
    )
    const specifier = t.importSpecifier(t.identifier(name), t.identifier(name))
    if (existing) existing.specifiers.push(specifier)
    else ast.program.body.unshift(t.importDeclaration([specifier], t.stringLiteral(moduleName)))
    declared.add(name)
  }
  ensure("react", "useState")
  ensure("immer", "produce")

  // Drop the store import once nothing creates one any more.
  const stillStores = (() => {
    let found = false
    traverse(ast, {
      CallExpression(path) {
        if (t.isIdentifier(path.node.callee, { name: "createStore" }) && path.scope.getBinding("createStore")) found = true
      },
    })
    return found
  })()
  if (!stillStores) {
    for (const node of [...ast.program.body]) {
      if (!t.isImportDeclaration(node) || node.source.value !== "@aicraft/ui/state") continue
      node.specifiers = node.specifiers.filter(
        (specifier) => !(t.isImportSpecifier(specifier) && t.isIdentifier(specifier.imported, { name: "createStore" })),
      )
      if (!node.specifiers.length) ast.program.body.splice(ast.program.body.indexOf(node), 1)
    }
  }

  const code = generate(ast, { jsescOption: { minimal: true } }, source).code
  if (write) await writeFile(file, code)
  console.log(`${write ? "wrote" : "would write"} ${file}${notes.length ? ` (${notes.join("; ")})` : ""}`)
}

/** Live `mutate(store, …)` and `setStore(…)` calls for one binding. */
function findCalls(ast: t.File, storeName: string, setterName: string) {
  const found: NodePath<t.CallExpression>[] = []
  traverse(ast, {
    CallExpression(path) {
      const callee = path.node.callee
      const name = t.isIdentifier(callee) ? callee.name : undefined
      if (name === "mutate") {
        if (t.isIdentifier(path.node.arguments[0], { name: storeName })) found.push(path)
        return
      }
      if (name !== setterName) return
      // Only the binding this declaration introduced; a same-named setter in
      // another scope is a different store.
      if (!path.scope.getBinding(setterName)) return
      if (path.scope.getBinding(setterName)?.identifier === undefined) return
      const args = path.node.arguments
      if (args.some((arg) => t.isSpreadElement(arg))) return
      if (t.isObjectExpression(args[0]) && args.length === 1) {
        found.push(path)
        return
      }
      if (t.isStringLiteral(args[0]) && args.length <= 2) found.push(path)
    },
  })
  return found
}
