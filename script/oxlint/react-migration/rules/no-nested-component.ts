import { defineRule } from "@oxlint/plugins"
import type { ESTree } from "@oxlint/plugins"

import { enclosingFunction, functionName, isFunction, returnsJsx } from "../shared/component.ts"

/**
 * Reject declaring a component inside another component. React compares
 * element types by reference, so a function recreated on every render becomes a
 * new type and unmounts the whole subtree below it, rerunning every effect once
 * per render.
 */
export const noNestedComponentRule = defineRule({
	meta: {
		type: "problem",
		docs: {
			description:
				"Disallow declaring a component inside another component; move it to module scope and pass what it needs as props.",
		},
		messages: {
			nestedComponent:
				"`{{name}}` is declared inside a component. React compares element types by reference, so every render creates a new type and remounts its whole subtree. Move `{{name}}` to module scope and pass what it needs as props.",
		},
	},
	createOnce(context) {
		const check = (node: ESTree.Node) => {
			if (!isFunction(node) || !returnsJsx(node)) return
			const name = functionName(node)
			if (name === null || !/^[A-Z]/.test(name)) return
			const outer = enclosingFunction(node)
			if (outer === null || !returnsJsx(outer)) return
			context.report({ node, messageId: "nestedComponent", data: { name } })
		}

		return {
			FunctionDeclaration: check,
			FunctionExpression: check,
			ArrowFunctionExpression: check,
		}
	},
})
