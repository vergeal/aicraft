import { chromium } from "./node_modules/.bun/playwright@1.60.0/node_modules/playwright/index.mjs"
const browser = await chromium.connectOverCDP("http://127.0.0.1:9333", { noDefaults: true })
const page = browser.contexts().flatMap((c) => c.pages())[0]
await page.addInitScript(() => {
  const original = console.error
  let hits = 0
  console.error = (...args) => {
    const text = args.map((a) => (typeof a === "string" ? a : String(a))).join(" ")
    if (text.includes("Maximum update depth") && hits++ === 0) {
      original("STACKDUMP " + new Error("trace").stack)
      const extra = args.map((a) => (a && typeof a === "object" && "stack" in a ? a.stack : null)).filter(Boolean)
      if (extra.length) original("ARGSTACK " + extra.join("\n"))
      else original("ARGS " + args.map((a) => { try { return JSON.stringify(a).slice(0, 300) } catch { return typeof a } }).join(" | "))
    }
    original(...args)
  }
})
await page.reload({ waitUntil: "domcontentloaded" })
await page.waitForTimeout(4000)
const out = []
page.on("console", () => {})
const text = await page.evaluate(() => window.__dump ?? "")
console.log("done")
await browser.close()
