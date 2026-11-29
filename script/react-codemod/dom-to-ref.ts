/**
 * Converts Solid's `let el: T | undefined` element bindings to React refs.
 *
 * Solid wrote into a plain variable through the JSX `ref` attribute:
 *
 *   let root: HTMLDivElement | undefined
 *   <div ref={root}>
 *   root?.focus()
 *
 * React's `ref` takes a ref object or a callback, so the variable becomes one:
 *
 *   const root = useRef<HTMLDivElement>(null)
 *   <div ref={root}>
 *   root.current?.focus()
 *
 * Both spellings of the binding convert: `ref={root}` and `ref={(el) => root = el}`.
 * Reads inside the same component are qualified with `.current`; a bare
 * identifier handed to another component or hook becomes `.current` too, since
 * those call sites want the element, not the ref.
 *
 * A binding assigned anywhere other than its own `ref` callback is reported and
 * left alone — that shape may be tracking something other than an element.
 *
 * Usage: bun script/react-codemod/dom-to-ref.ts [--write] <file...>
 */
import { readFile, writeFile } from "node:fs/promises"
import { parse } from "@babel/parser"
import generate from "@babel/generator"
import * as t from "@babel/types"
import traverse, { type NodePath, type Scope } from "@babel/traverse"

const write = process.argv.includes("--write")
const files = process.argv.slice(2).filter((arg) => !arg.startsWith("--"))

const elementType = (node: t.VariableDeclarator): t.TSType | undefined => {
  if (!t.isIdentifier(node.id) || node.init !== null) return undefined
  const annotation = node.id.typeAnnotation
  if (!t.isTSTypeAnnotation(annotation)) return undefined
  const type = annotation.typeAnnotation
  if (t.isTSUnionType(type)) {
    const defined = type.types.filter((part) => !t.isTSUndefinedKeyword(part))
    return defined.length === 1 ? defined[0] : undefined
  }
  return type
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

  // Collect first: mutating the declaration invalidates collected paths.
  const found: { node: t.VariableDeclarator; name: string; type: t.TSType; scope: Scope }[] = []
  traverse(ast, {
    VariableDeclarator(path) {
      if (!t.isVariableDeclaration(path.parent) || path.parent.kind !== "let") return
      const type = elementType(path.node)
      if (!type) return
      found.push({ node: path.node, name: (path.node.id as t.Identifier).name, type, scope: path.scope })
    },
  })

  for (const { node, name, type, scope } of found) {
    const binding = scope.getBinding(name)
    if (!binding) continue

    // Where the binding is written: its own `ref` callback, or nothing.
    // Every write must be the same ref callback: Solid assigned the element
    // once when it mounted and once when it unmounted.
    const callbacks = new Set<t.Node>()
    let refCallback: NodePath<t.ArrowFunctionExpression> | undefined
    for (const violation of binding.constantViolations) {
      const assignment = violation.node
      if (!t.isAssignmentExpression(assignment) || assignment.operator !== "=") {
        notes.push(`${name}: not a plain assignment`)
        break
      }
      const fn = violation.getFunctionParent()
      if (!fn || !fn.isArrowFunctionExpression()) {
        notes.push(`${name}: assigned outside an arrow`)
        break
      }
      callbacks.add(fn.node)
      refCallback = fn
    }
    if (notes.some((note) => note.startsWith(`${name}:`))) continue
    if (callbacks.size > 1) {
      notes.push(`${name}: assigned from more than one callback`)
      continue
    }

    // Rewrite every read to the ref object's `.current` first, then the
    // declaration, so the collected paths stay valid during the rewrite.
    for (const reference of binding.referencePaths) {
      // The `ref` callback's parameter is a different binding, not this one.
      const parent = reference.parent
      if (t.isAssignmentExpression(parent) && parent.right === reference.node) continue
      const replace = (target: t.Expression) => {
        reference.replaceWith(t.memberExpression(t.identifier(name), t.identifier("current")))
        void target
      }
      if (t.isMemberExpression(parent) && parent.object === reference.node) {
        parent.object = t.memberExpression(t.identifier(name), t.identifier("current"))
        continue
      }
      if (t.isOptionalMemberExpression(parent) && parent.object === reference.node) {
        parent.object = t.memberExpression(t.identifier(name), t.identifier("current"))
        continue
      }
      if (t.isCallExpression(parent) && parent.callee === reference.node) {
        parent.callee = t.memberExpression(t.identifier(name), t.identifier("current"))
        continue
      }
      if (t.isOptionalCallExpression(parent) && parent.callee === reference.node) {
        parent.callee = t.memberExpression(t.identifier(name), t.identifier("current"))
        continue
      }
      // Any other position wants the element itself.
      replace(t.cloneNode(reference.node, true))
    }

    // `ref={(el) => name = el}` becomes `ref={name}`.
    if (refCallback) {
      const assignment = refCallback.node.body
      const isWrite = (body: t.Node | null) =>
        t.isAssignmentExpression(body) &&
        t.isIdentifier(body.left, { name }) &&
        body.operator === "="
      if (isWrite(assignment)) {
        refCallback.replaceWith(t.identifier(name))
      } else if (
        t.isBlockStatement(assignment) &&
        assignment.body.length === 1 &&
        t.isExpressionStatement(assignment.body[0]) &&
        isWrite(assignment.body[0].expression)
      ) {
        refCallback.replaceWith(t.identifier(name))
      } else {
        notes.push(`${name}: ref callback does more than assign`)
        continue
      }
    }

    const declaration = node as t.VariableDeclarator
    declaration.id = t.identifier(name)
    const call = t.callExpression(t.identifier("useRef"), [t.nullLiteral()])
    call.typeParameters = t.tsTypeParameterInstantiation([type])
    declaration.init = call
    changed = true
  }

  if (!changed) {
    if (notes.length) console.log(`skip ${file}: ${notes.join("; ")}`)
    continue
  }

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
  if (referenced.has("useRef") && !declared.has("useRef")) {
    const existing = ast.program.body.find(
      (node): node is t.ImportDeclaration => t.isImportDeclaration(node) && node.source.value === "react",
    )
    const specifier = t.importSpecifier(t.identifier("useRef"), t.identifier("useRef"))
    const have = existing?.specifiers.some(
      (item) => t.isImportSpecifier(item) && t.isIdentifier(item.imported, { name: "useRef" }),
    )
    if (existing && !have) existing.specifiers.push(specifier)
    else if (!existing) ast.program.body.unshift(t.importDeclaration([specifier], t.stringLiteral("react")))
    declared.add("useRef")
  }

  const code = generate(ast, { jsescOption: { minimal: true } }, source).code
  if (write) await writeFile(file, code)
  console.log(`${write ? "wrote" : "would write"} ${file}${notes.length ? ` (${notes.join("; ")})` : ""}`)
}
