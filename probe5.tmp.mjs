import { chromium } from "./node_modules/.bun/playwright@1.60.0/node_modules/playwright/index.mjs"
const browser = await chromium.connectOverCDP("http://127.0.0.1:9333", { noDefaults: true })
const page = browser.contexts().flatMap((c) => c.pages())[0]
const logs = []
page.on("console", (m) => logs.push(m.text()))
await page.addInitScript(() => {
  const original = console.error
  let hits = 0
  console.error = (...args) => {
    const text = args.map((a) => (typeof a === "string" ? a : String(a))).join(" ")
    if (text.includes("Maximum update depth") && hits++ === 0) {
      original("STACKDUMP\n" + new Error("trace").stack)
    }
    original(...args)
  }
})
await page.reload({ waitUntil: "domcontentloaded" })
await page.waitForTimeout(4000)
const dump = logs.find((l) => l.includes("STACKDUMP"))
console.log(dump ? dump.slice(0, 3000) : "no dump; logs=" + logs.slice(0, 5).join("\n"))
await browser.close()
