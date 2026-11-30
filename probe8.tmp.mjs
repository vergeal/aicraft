import { chromium } from "./node_modules/.bun/playwright@1.60.0/node_modules/playwright/index.mjs"
const browser = await chromium.connectOverCDP("http://127.0.0.1:9333", { noDefaults: true })
const page = browser.contexts().flatMap((c) => c.pages())[0]
await page.reload({ waitUntil: "domcontentloaded" })
await page.waitForTimeout(8000)
const out = await page.evaluate(() => {
  const root = document.querySelector("#root")
  const log = []
  const walk = (node, depth) => {
    if (depth > 6) return
    for (const child of node.children) {
      log.push("  ".repeat(depth) + child.tagName + (child.dataset?.component ? `[${child.dataset.component}]` : "") + (child.getAttribute("style") || ""))
      walk(child, depth + 1)
    }
  }
  walk(root, 0)
  return log.join("\n")
})
console.log(out)
await browser.close()
