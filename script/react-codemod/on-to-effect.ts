#!/usr/bin/env bun
/**
 * Rewrites Solid's `on(source, handler, options)` into a React effect.
 *
 * Solid's `on` names the value an effect follows and defer makes it skip the
 * first run. React expresses the same thing with a dependency list, so
 *
 *   useEffect(on(dep, (value) => { … }, { defer: true }))
 *
 * becomes
 *
 *   useEffect(() => {
 *     const value = dep
 *     …           // `defer` is dropped: React already skips nothing, and a
 *   }, [dep])     // value the caller cared about is in the list
 *
 * The rewrite is AST-based because the handler body routinely contains nested
 * calls and JSX, which a text rewrite splits at the wrong comma.
 *
 * Usage: bun script/react-codemod/on-to-effect.ts <file...>
 */
import { readFile, writeFile } from "node:fs/promises"
import { parse } from "@babel/parser"
import generate from "@babel/generator"
import * as t from "@babel/types"
import traverse from "@babel/traverse"

for (const file of process.argv.slice(2)) {
  const source = await readFile(file, "utf8").catch(() => undefined)
  if (source === undefined) continue
  if (!/\bon\(/.test(source)) continue

  const ast = parse(source, { sourceType: "module", plugins: ["typescript", "jsx"] })
  let changed = false

  traverse(ast, {
    CallExpression(path) {
      if (!t.isIdentifier(path.node.callee, { name: "on" })) return
      // Guard: only `useEffect(on(...))` or a bare `on(...)` statement.
      const parent = path.parentPath
      const insideEffect =
        parent.isCallExpression() && t.isIdentifier((parent.node as t.CallExpression).callee, { name: "useEffect" })
      const bareStatement = parent.isExpressionStatement()
      if (!insideEffect && !bareStatement) return
      // Only the shape `on(source, handler)` / `on(source, handler, options)`.
      const [sourceArg, handler, options] = path.node.arguments
      if (!sourceArg || !handler) return
      if (!t.isExpression(sourceArg) || !t.isExpression(handler)) return

      const fn = t.isArrowFunctionExpression(handler) || t.isFunctionExpression(handler) ? handler : undefined

      // The dependency is the source expression, or its value when it is a
      // thunk (`() => x` → `[x]`).
      const dependency =
        t.isArrowFunctionExpression(sourceArg) && sourceArg.params.length === 0 && t.isExpression(sourceArg.body)
          ? sourceArg.body
          : sourceArg

      // The effect body binds the handler's parameter to the read value, then
      // runs the handler's statements.
      const statements: t.Statement[] = []
      if (fn) {
        const param = fn.params[0]
        if (t.isIdentifier(param)) {
          statements.push(
            t.variableDeclaration("const", [
              t.variableDeclarator(t.identifier(param.name), t.cloneNode(dependency, true)),
            ]),
          )
        }
        if (t.isBlockStatement(fn.body)) {
          for (const statement of fn.body.body) {
            // A nested `useEffect(() => cleanup, [])` came from `onCleanup`. It
            // becomes the outer effect's return, which is where React expects
            // a cleanup.
            if (
              t.isExpressionStatement(statement) &&
              t.isCallExpression(statement.expression) &&
              t.isIdentifier(statement.expression.callee, { name: "useEffect" })
            ) {
              const [inner] = statement.expression.arguments
              if (t.isArrowFunctionExpression(inner) || t.isFunctionExpression(inner)) {
                // The inner body is either the cleanup expression or a block
                // whose single `return` is it.
                const body = inner.body
                const expression = t.isBlockStatement(body)
                  ? body.body.flatMap((item) =>
                      t.isReturnStatement(item) && item.argument ? [item.argument] : [],
                    )[0]
                  : body
                if (expression) {
                  statements.push(t.returnStatement(expression))
                  continue
                }
              }
            }
            statements.push(statement)
          }
        } else statements.push(t.expressionStatement(fn.body))
      } else {
        statements.push(t.expressionStatement(handler))
      }

      const deps = t.arrayExpression([t.cloneNode(dependency, true)])
      if (!t.isBlockStatement(handler) && !fn) {
        // `on(dep, expr)` — keep the expression and the dependency.
        const replacement = t.callExpression(t.identifier("useEffect"), [
          t.arrowFunctionExpression([], t.blockStatement(statements)),
          deps,
        ])
        if (insideEffect) parent.replaceWith(replacement)
        else path.replaceWith(replacement)
        changed = true
        void options
        return
      }

      const replacement = t.callExpression(t.identifier("useEffect"), [
        t.arrowFunctionExpression([], t.blockStatement(statements)),
        deps,
      ])
      // `useEffect(on(...))` → replace the whole call, not just its argument.
      if (insideEffect) parent.replaceWith(replacement)
      else path.replaceWith(replacement)
      changed = true
      void options
    },
  })

  if (!changed) continue
  await writeFile(file, generate(ast, { jsescOption: { minimal: true } }, source).code)
  console.log("rewrote on() in", file)
}
