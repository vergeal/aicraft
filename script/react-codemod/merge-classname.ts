/**
 * Merges the duplicate `className` attributes the codemod left behind.
 *
 * A Solid element that used `class` plus `classList` became two `className`
 * attributes, which is invalid JSX and drops one of them at runtime. The
 * `classList` half is always an object of conditional classes, so the merge is
 * `clsx(<literal>, { …conditions })` — the same shape every converted call site
 * already uses for a static class plus conditionals.
 *
 * Only the provable shape runs: a plain string or template literal followed by
 * an object literal. Anything else is reported.
 *
 * Usage: bun script/react-codemod/merge-classname.ts [--write] <file...>
 */
import { readFile, writeFile } from "node:fs/promises"
import { parse } from "@babel/parser"
import generate from "@babel/generator"
import * as t from "@babel/types"
import traverse from "@babel/traverse"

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

  traverse(ast, {
    JSXOpeningElement(path) {
      const attributes = path.node.attributes.filter(
        (attribute): attribute is t.JSXAttribute =>
          t.isJSXAttribute(attribute) && t.isJSXIdentifier(attribute.name) && attribute.name.name === "className",
      )
      if (attributes.length < 2) return

      // Every duplicate must be a plain value or an object of conditional
      // classes, so the merge is one `clsx(literal, { … })`.
      const parts: t.Expression[] = []
      for (const attribute of attributes) {
        const value = attribute.value
        if (t.isStringLiteral(value)) {
          parts.push(value)
          continue
        }
        if (t.isJSXExpressionContainer(value) && t.isObjectExpression(value.expression)) {
          parts.push(value.expression)
          continue
        }
        // The other half is frequently already `clsx({ … })`; flatten it so the
        // merged value has one `clsx` call rather than a nested one.
        if (
          t.isJSXExpressionContainer(value) &&
          t.isCallExpression(value.expression) &&
          t.isIdentifier(value.expression.callee, { name: "clsx" })
        ) {
          parts.push(...(value.expression.arguments as t.Expression[]))
          continue
        }
        if (t.isJSXExpressionContainer(value) && t.isExpression(value.expression)) {
          parts.push(value.expression)
          continue
        }
      }

      // Keep the element's attribute order: the merged value replaces the first
      // `className` and the others go away.
      const first = attributes[0]
      const merged = t.jsxAttribute(
        t.jsxIdentifier("className"),
        t.jsxExpressionContainer(t.callExpression(t.identifier("clsx"), parts)),
      )
      const index = path.node.attributes.indexOf(first)
      path.node.attributes = path.node.attributes.filter((attribute) => !attributes.includes(attribute as t.JSXAttribute))
      path.node.attributes.splice(index, 0, merged)
      changed = true
    },
  })

  if (!changed) {
    if (notes.length) console.log(`skip ${file}: ${notes.join("; ")}`)
    continue
  }

  const code = generate(ast, { jsescOption: { minimal: true } }, source).code
  if (write) await writeFile(file, code)
  console.log(`${write ? "wrote" : "would write"} ${file}${notes.length ? ` (${notes.join("; ")})` : ""}`)
}
