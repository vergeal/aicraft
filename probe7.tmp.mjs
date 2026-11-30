import { chromium } from "./node_modules/.bun/playwright@1.60.0/node_modules/playwright/index.mjs"
const browser = await chromium.connectOverCDP("http://127.0.0.1:9333", { noDefaults: true })
const page = browser.contexts().flatMap((c) => c.pages())[0]
const logs = []
page.on("console", (m) => { if (m.type() === "error" || m.type() === "warning") logs.push(`[${m.type()}] ${m.text().slice(0,400)}`) })
page.on("pageerror", (e) => logs.push("[pageerror] " + (e.stack || String(e)).slice(0, 1200)))
await page.reload({ waitUntil: "domcontentloaded" })
await page.waitForTimeout(15000)
const info = await page.evaluate(() => ({
  htmlLen: document.body.innerHTML.length,
  rootHTML: (document.querySelector("#root")?.innerHTML ?? "").slice(0, 1500),
  text: (document.body.innerText || "").slice(0, 600),
}))
console.log(JSON.stringify(info, null, 1))
console.log("=== LOGS ===")
console.log(logs.slice(0, 12).join("\n\n"))
await browser.close()
