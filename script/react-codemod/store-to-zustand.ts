#!/usr/bin/env bun
/**
 * Solid store → zustand, on the AST.
 *
 * Solid's `setStore(...)` takes a path followed by a value:
 *
 *   setStore("session", "active", next)
 *   setStore("session", "info", id, { … })
 *   setStore(produce((draft) => …))
 *
 * zustand mutates a draft, so each call becomes a `mutate` whose recipe walks
 * the same path. Doing this on the AST keeps nested calls, template literals
 * and object arguments intact — a text rewrite splits them at the wrong comma.
 *
 * Usage: bun script/react-codemod/store-to-zustand.ts <file...>
 */
import { readFile, writeFile } from "node:fs/promises"
import { parse } from "@babel/parser"
import generate from "@babel/generator"
import * as t from "@babel/types"
import traverse from "@babel/traverse"

for (const file of process.argv.slice(2)) {
  const source = await readFile(file, "utf8")
  if (!/setStore\(|createStore/.test(source)) continue

  const ast = parse(source, { sourceType: "module", plugins: ["typescript", "jsx"] })
  let changed = false

  traverse(ast, {
    CallExpression(path) {
      if (!t.isIdentifier(path.node.callee, { name: "setStore" })) return
      const args = path.node.arguments.filter(
        (arg): arg is t.Expression | t.SpreadElement => t.isExpression(arg) || t.isSpreadElement(arg),
      )
      if (!args.length) return

      // `setStore(produce(recipe))` → `mutate(store, recipe)`
      const first = args[0]
      if (t.isCallExpression(first) && t.isIdentifier(first.callee, { name: "produce" })) {
        const recipe = first.arguments[0]
        if (recipe) {
          path.node.callee = t.identifier("mutate")
          path.node.arguments = [t.identifier("store"), recipe as t.Expression]
          changed = true
        }
        return
      }

      // `setStore({ … })` replaces top-level keys.
      if (t.isObjectExpression(first) && args.length === 1) {
        path.node.callee = t.identifier("mutate")
        path.node.arguments = [
          t.identifier("store"),
          t.arrowFunctionExpression(
            [t.identifier("d")],
            t.blockStatement(
              first.properties.flatMap((prop) => {
                if (!t.isObjectProperty(prop) || !t.isIdentifier(prop.key)) return []
                return [t.expressionStatement(t.assignmentExpression("=", t.memberExpression(t.identifier("d"), prop.key), prop.value as t.Expression))]
              }),
            ),
          ),
        ]
        changed = true
        return
      }

      // Path form: every argument but the last is a path segment, either a
      // literal key or a computed one (`sessionID`, an index). The last is the
      // value. A path that starts with a non-literal is not a Solid path call.
      if (!t.isStringLiteral(args[0] as t.Node)) return
      const segments = args.slice(0, -1)
      const value = args[args.length - 1]
      if (!t.isExpression(value)) return
      if (segments.some((segment) => t.isSpreadElement(segment))) return

      // Build `d.a["b"][sessionID].c = value`, keeping literal keys as members
      // and computed segments as element access.
      let target: t.Expression = t.identifier("d")
      for (const raw of segments) {
        const segment = raw as t.Expression
        if (t.isStringLiteral(segment)) {
          target = /^\d+$/.test(segment.value)
            ? t.memberExpression(target, t.numericLiteral(Number(segment.value)), true)
            : t.memberExpression(target, t.identifier(segment.value), false)
          continue
        }
        target = t.memberExpression(target, segment, true)
      }

      // Solid's `setStore(path, value)` semantics depend on the value:
      //   - an object merges into the existing subtree (own keys only);
      //   - `produce(recipe)` runs the recipe over that subtree;
      //   - anything else replaces the slot.
      // Writing all three as an assignment loses the merge, which silently
      // drops every field the caller did not mention.
      let assigned: t.Expression = value
      if (t.isCallExpression(value) && t.isIdentifier(value.callee, { name: "produce" })) {
        assigned = t.callExpression(t.identifier("produce"), [t.cloneNode(target, true), ...value.arguments])
      } else if (t.isObjectExpression(value)) {
        assigned = t.callExpression(t.identifier("merge"), [t.cloneNode(target, true), value])
      } else if (t.isArrowFunctionExpression(value) || t.isFunctionExpression(value)) {
        // `setStore(path, (prev) => next)` reads the current slot; the recipe is
        // called with it so the merge inside keeps working.
        const param = value.params[0]
        const call = t.callExpression(value, [t.cloneNode(target, true)])
        assigned = call
        void param
      }

      path.node.callee = t.identifier("mutate")
      path.node.arguments = [
        t.identifier("store"),
        t.arrowFunctionExpression(
          [t.identifier("d")],
          t.blockStatement([t.expressionStatement(t.assignmentExpression("=", target, assigned))]),
        ),
      ]
      changed = true
    },

    VariableDeclarator(path) {
      const init = path.node.init
      const id = path.node.id
      if (!t.isCallExpression(init)) return
      if (!t.isIdentifier(init.callee, { name: "createStore" })) return
      if (!t.isArrayPattern(id) || id.elements.length !== 2) return
      const first = id.elements[0]
      if (!t.isIdentifier(first)) return
      // `const [store, setStore] = createStore(init)` → `const store = createStore(init)`
      path.node.id = t.identifier(first.name)
      changed = true
    },
  })

  if (!changed) continue
  const code = generate(ast, { jsescOption: { minimal: true } }, source).code
  await writeFile(file, code)
  console.log("converted", file)
}
