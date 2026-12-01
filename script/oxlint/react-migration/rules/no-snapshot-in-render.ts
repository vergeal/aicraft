import { defineRule } from "@oxlint/plugins"

import { enclosingFunction, returnsJsx } from "../shared/component.ts"
import { importsFrom } from "../shared/scope.ts"

const SNAPSHOT_MODULE = "@aicraft/ui/state"

/**
 * Reject reading a store snapshot inside a component. `snapshot()` returns the
 * value at that moment without subscribing, so the component keeps rendering
 * the first value it saw even after the store changes.
 */
export const noSnapshotInRenderRule = defineRule({
	meta: {
		type: "problem",
		docs: {
			description:
				"Disallow calling snapshot() inside a component body; a component that renders store data subscribes with useStore.",
		},
		messages: {
			snapshotInRender:
				"`snapshot()` reads the value once and never subscribes, so this component will not re-render when the store changes. Read it with `useStore(store, selector)` instead; keep `snapshot()` for code that does not render.",
		},
	},
	createOnce(context) {
		return {
			CallExpression(node) {
				if (node.callee.type !== "Identifier" || node.callee.name !== "snapshot") return
				if (!importsFrom(context.sourceCode, node.callee, SNAPSHOT_MODULE)) return
				const owner = enclosingFunction(node)
				if (owner === null || !returnsJsx(owner)) return
				context.report({ node, messageId: "snapshotInRender" })
			},
		}
	},
})
