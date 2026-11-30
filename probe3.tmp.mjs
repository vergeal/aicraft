import { chromium } from "./node_modules/.bun/playwright@1.60.0/node_modules/playwright/index.mjs"
const browser = await chromium.connectOverCDP("http://127.0.0.1:9333", { noDefaults: true })
const page = browser.contexts().flatMap((c) => c.pages())[0]
const logs = []
let captured = 0
page.on("console", (m) => {
  const text = m.text()
  if (m.type() === "error" && text.includes("Maximum update depth") && captured++ > 0) return
  logs.push(`[${m.type()}] ${text.slice(0, 700)}`)
})
page.on("pageerror", (e) => logs.push("[pageerror] " + (e.stack || String(e)).slice(0, 2500)))
await page.reload({ waitUntil: "domcontentloaded" })
await page.waitForTimeout(5000)
console.log(logs.slice(0, 8).join("\n\n"))
await browser.close()
