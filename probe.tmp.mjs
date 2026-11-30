import { chromium } from "./node_modules/.bun/playwright@1.60.0/node_modules/playwright/index.mjs"

const browser = await chromium.connectOverCDP("http://127.0.0.1:9333", { noDefaults: true })
const pages = browser.contexts().flatMap((c) => c.pages())
console.log("pages:", pages.length)
for (const page of pages) {
  const errors = []
  page.on("console", (m) => { if (m.type() === "error") errors.push(m.text().slice(0, 300)) })
  page.on("pageerror", (e) => errors.push("PAGEERROR " + String(e).slice(0, 400)))
  await page.waitForTimeout(1500)
  const info = await page.evaluate(() => ({
    url: location.href,
    title: document.title,
    bodyText: (document.body.innerText || "").slice(0, 400),
    rootChildren: document.querySelector("#root")?.children.length ?? -1,
    htmlLen: document.body.innerHTML.length,
  }))
  console.log(JSON.stringify(info, null, 1))
  console.log("errors:", errors.slice(0, 12))
}
await browser.close()
