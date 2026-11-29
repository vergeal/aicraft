#!/usr/bin/env bun
/**
 * Progress report for the React migration.
 *
 * Type errors alone do not say how much work is left: a file can typecheck
 * cleanly while still holding a Solid accessor that only breaks at runtime.
 * This prints the two numbers that do:
 *
 *   - files still calling a Solid-only API, per package;
 *   - type errors per package, broken down by error code.
 *
 * Usage: bun script/react-codemod/progress.ts
 */
import { $ } from "bun"

const packages = ["ui", "session-ui", "gui-plugins", "app", "client", "web", "stories", "desktop", "aix", "sdk"]

/**
 * Solid-only identifiers. A file matching any of these still carries Solid
 * code, whatever its imports say — the conversion removed imports first, so a
 * clean import list proves nothing.
 */
const solidApis = [
  "createSignal",
  "createMemo",
  "createEffect",
  "createRenderEffect",
  "createComputed",
  "createResource",
  "createRoot",
  "createReaction",
  "onMount",
  "onCleanup",
  "untrack",
  "mergeProps",
  "splitProps",
  "createSelector",
  "createDeferred",
  "Show",
  "For",
  "Switch",
  "Match",
  "Index",
  "Portal",
  "Dynamic",
  "SuspenseList",
]

/**
 * `createStore` and `batch` have React implementations in this repository
 * (`@aicraft/ui/state`), so a call to them is not evidence of Solid code.
 */

/**
 * Names that are Solid's but that this repository now also defines itself, with
 * React semantics. `createStore` and `batch` moved into `@aicraft/ui/state` and
 * a local `batch` helper, so their presence says nothing about Solid.
 *
 * A file whose only match is one of these is not counted.
 */

// `For`/`Show` are also English words and JSX component names in tests, so the
// scan requires a tag or call form rather than a bare word.
const pattern = new RegExp(
  `\\b(${solidApis.join("|")})\\s*[(<]|<(?:${solidApis.join("|")})[\\s/>]`,
)

async function solidFiles(pkg: string) {
  const dir = `packages/${pkg}`
  const glob = new Bun.Glob("**/*.{ts,tsx}")
  let count = 0
  let testCount = 0
  const hits: string[] = []
  for await (const file of glob.scan({ cwd: dir })) {
    if (file.includes("node_modules") || file.includes("/dist/")) continue
    if (!/\.(ts|tsx)$/.test(file)) continue
    const source = await Bun.file(`${dir}/${file}`).text()
    if (!pattern.test(source)) continue

    // Tests, stories and fixtures carry sample code and `createRoot` wrappers;
    // they are rewritten last, so they are counted apart from shipped code.
    const isTest = /(^|\/)(test|tests|e2e|component-tests|test-browser|stories|fixture|__tests__)\//.test(file)
      || /\.(test|spec|stories)\./.test(file)
      || /\.fixture\./.test(file)

    // A file importing our own state module is using our `createStore`, not
    // Solid's; drop those names from the check before deciding.

    count += 1
    hits.push(file)
    if (isTest) testCount += 1
  }
  return { count, testCount, hits }
}

async function typeErrors(pkg: string) {
  const dir = `packages/${pkg}`
  const exists = await Bun.file(`${dir}/package.json`).exists()
  if (!exists) return { total: 0, byCode: {} as Record<string, number> }

  const result =
    await $`cd ${dir} && bun run typecheck:tsc`.nothrow().quiet()
  const output = result.stdout.toString() + result.stderr.toString()
  const byCode: Record<string, number> = {}
  let total = 0
  for (const match of output.matchAll(/error (TS\d+):/g)) {
    total += 1
    byCode[match[1]!] = (byCode[match[1]!] ?? 0) + 1
  }
  return { total, byCode }
}

console.log("package        src solid   test/story   type errors")
console.log("─".repeat(58))
const rows: Array<{
  pkg: string
  solid: number
  solidTests: number
  hits: string[]
  errors: number
  byCode: Record<string, number>
}> = []

for (const pkg of packages) {
  if (!(await Bun.file(`packages/${pkg}/package.json`).exists())) continue
  const solid = await solidFiles(pkg)
  const errors = await typeErrors(pkg)
  rows.push({ pkg, solid: solid.count - solid.testCount, solidTests: solid.testCount, hits: solid.hits.filter((file) => !/(^|\/)(test|tests|e2e|component-tests|test-browser|stories|fixture|__tests__)\//.test(file) && !/\.(test|spec|stories)\./.test(file) && !/\.fixture\./.test(file)), errors: errors.total, byCode: errors.byCode })
  const shipped = solid.count - solid.testCount
  console.log(
    `${pkg.padEnd(14)} ${String(shipped).padStart(9)}   ${String(solid.testCount).padStart(10)}   ${String(errors.total).padStart(11)}`,
  )
}

const solidTotal = rows.reduce((sum, row) => sum + row.solid, 0)
const testTotal = rows.reduce((sum, row) => sum + row.solidTests, 0)
const errorTotal = rows.reduce((sum, row) => sum + row.errors, 0)
console.log("─".repeat(58))
console.log(`${"total".padEnd(14)} ${String(solidTotal).padStart(9)}   ${String(testTotal).padStart(10)}   ${String(errorTotal).padStart(11)}`)

console.log("\nBy error code (whole workspace)")
const codes: Record<string, number> = {}
for (const row of rows) for (const [code, count] of Object.entries(row.byCode)) codes[code] = (codes[code] ?? 0) + count
for (const [code, count] of Object.entries(codes).sort((a, b) => b[1] - a[1]).slice(0, 12)) {
  console.log(`  ${code.padEnd(8)} ${String(count).padStart(6)}`)
}

console.log("\nFiles still carrying Solid APIs")
for (const row of rows) {
  if (!row.solid) continue
  console.log(`\n${row.pkg} (${row.solid})`)
  for (const file of row.hits.slice(0, 12)) console.log(`  ${file}`)
  if (row.hits.length > 12) console.log(`  … ${row.hits.length - 12} more`)
}
