import { eslintCompatPlugin } from "@oxlint/plugins"

import { noNestedComponentRule } from "./rules/no-nested-component.ts"
import { noSnapshotInRenderRule } from "./rules/no-snapshot-in-render.ts"

/**
 * Rules that catch the Solid-to-React migration's characteristic mistakes:
 * code that kept Solid's timing model while running under React's renderer.
 */
const reactMigrationPlugin = eslintCompatPlugin({
	meta: { name: "react-migration" },
	rules: {
		"no-nested-component": noNestedComponentRule,
		"no-snapshot-in-render": noSnapshotInRenderRule,
	},
})

export default reactMigrationPlugin
