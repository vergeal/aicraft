import type { ESTree, Scope, SourceCode, Variable } from "@oxlint/plugins"

/** Resolve an identifier to its binding by walking lexical scopes upward. */
export function resolveVariable(
	sourceCode: SourceCode,
	identifier: ESTree.IdentifierReference,
): Variable | null {
	let scope: Scope | null = sourceCode.getScope(identifier)
	while (scope !== null) {
		const variable = scope.set.get(identifier.name)
		if (variable !== undefined) return variable
		scope = scope.upper
	}
	return null
}

/** Whether an identifier is imported from `module`, by name or as the default import. */
export function importsFrom(
	sourceCode: SourceCode,
	identifier: ESTree.IdentifierReference,
	module: string,
): boolean {
	const variable = resolveVariable(sourceCode, identifier)
	if (variable === null) return false
	return variable.defs.some(
		(definition) =>
			definition.type === "ImportBinding" &&
			definition.parent?.type === "ImportDeclaration" &&
			definition.parent.source.value === module,
	)
}
