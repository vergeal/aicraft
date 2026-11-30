import { chromium } from "./node_modules/.bun/playwright@1.60.0/node_modules/playwright/index.mjs"
const browser = await chromium.connectOverCDP("http://127.0.0.1:9333", { noDefaults: true })
const page = browser.contexts().flatMap((c) => c.pages())[0]
const logs = []
page.on("console", (m) => logs.push(m.text()))
await page.reload({ waitUntil: "domcontentloaded" })
await page.waitForTimeout(12000)
console.log(logs.filter((l) => l.includes("[debug]")).slice(-4).join("\n"))
console.log("--- 错误 ---")
console.log(logs.filter((l) => !l.includes("[debug]") && !l.includes("Download the React") && !l.includes("vite")).slice(0, 8).join("\n"))
await browser.close()
