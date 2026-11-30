import { chromium } from "./node_modules/.bun/playwright@1.60.0/node_modules/playwright/index.mjs"
const browser = await chromium.connectOverCDP("http://127.0.0.1:9333", { noDefaults: true })
const page = browser.contexts().flatMap((c) => c.pages())[0]
const logs = []
page.on("console", (m) => logs.push(`[${m.type()}] ${m.text().slice(0, 500)}`))
page.on("pageerror", (e) => logs.push("[pageerror] " + (e.stack || String(e)).slice(0, 900)))
await page.reload({ waitUntil: "domcontentloaded" })
await page.waitForTimeout(6000)
const info = await page.evaluate(() => ({
  htmlLen: document.body.innerHTML.length,
  rootHTML: (document.querySelector("#root")?.innerHTML ?? "").slice(0, 600),
  bodyText: (document.body.innerText || "").slice(0, 500),
  scripts: Array.from(document.scripts).map((s) => s.src).slice(0, 8),
}))
console.log(JSON.stringify(info, null, 1))
console.log("=== LOGS ===")
console.log(logs.slice(0, 25).join("\n"))
await browser.close()
