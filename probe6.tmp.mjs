import { chromium } from "./node_modules/.bun/playwright@1.60.0/node_modules/playwright/index.mjs"
const browser = await chromium.connectOverCDP("http://127.0.0.1:9333", { noDefaults: true })
const page = browser.contexts().flatMap((c) => c.pages())[0]
const missing = []
page.on("requestfailed", (r) => missing.push("FAILED " + r.url()))
page.on("response", (r) => { if (r.status() >= 400) missing.push(r.status() + " " + r.url()) })
await page.reload({ waitUntil: "domcontentloaded" })
await page.waitForTimeout(8000)
console.log("404s:", [...new Set(missing)].slice(0, 10).join("\n"))
const info = await page.evaluate(() => ({
  overlay: !!document.querySelector('[data-component="startup-overlay"]'),
  bodyText: (document.body.innerText || "").slice(0, 300),
  htmlLen: document.body.innerHTML.length,
}))
console.log(JSON.stringify(info, null, 1))
await browser.close()
