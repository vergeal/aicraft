import type { ESTree } from "@oxlint/plugins"

export type FunctionNode =
	| ESTree.ArrowFunctionExpression
	| ESTree.FunctionDeclaration
	| ESTree.FunctionExpression

/** The nearest function that lexically contains `node`, if any. */
export function enclosingFunction(node: ESTree.Node): FunctionNode | null {
	let current: ESTree.Node | null = node.parent
	while (current !== null && current.type !== "Program") {
		if (isFunction(current)) return current
		current = current.parent
	}
	return null
}

export function isFunction(node: ESTree.Node): node is FunctionNode {
	return (
		node.type === "ArrowFunctionExpression" ||
		node.type === "FunctionDeclaration" ||
		node.type === "FunctionExpression"
	)
}

/** The name a function is bound to, such as `Row` in `const Row = () => …`. */
export function functionName(node: FunctionNode): string | null {
	if (node.type === "FunctionDeclaration" && node.id !== null) return node.id.name
	if (node.type === "FunctionExpression" && node.id !== null) return node.id.name
	const parent = node.parent
	if (parent !== null && parent.type === "VariableDeclarator" && parent.id.type === "Identifier") {
		return parent.id.name
	}
	return null
}

/**
 * Whether a function returns JSX. That is the signal a function is a component
 * rather than a plain helper, and it is what makes a nested declaration remount
 * its subtree: React compares element types by reference, so a new function per
 * render is a new type.
 */
export function returnsJsx(node: FunctionNode): boolean {
	if (node.body.type !== "BlockStatement") return containsJsx(node.body)
	return node.body.body.some(
		(statement) =>
			statement.type === "ReturnStatement" &&
			statement.argument !== null &&
			containsJsx(statement.argument),
	)
}

function containsJsx(node: ESTree.Node): boolean {
	if (node.type === "JSXElement" || node.type === "JSXFragment") return true
	if (node.type === "ConditionalExpression") {
		return containsJsx(node.consequent) || containsJsx(node.alternate)
	}
	if (node.type === "LogicalExpression") return containsJsx(node.left) || containsJsx(node.right)
	if (node.type === "SequenceExpression") return node.expressions.some(containsJsx)
	if (node.type === "TSAsExpression" || node.type === "TSNonNullExpression") {
		return containsJsx(node.expression)
	}
	return false
}
