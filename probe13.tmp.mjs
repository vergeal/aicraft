import { chromium } from './node_modules/.bun/playwright@1.60.0/node_modules/playwright/index.mjs'
const browser = await chromium.connectOverCDP('http://127.0.0.1:9333', { noDefaults: true })
const pages = browser.contexts().flatMap(c => c.pages())
const page = pages.find(p => p.url().includes('5174')) ?? pages[0]
await new Promise(r => setTimeout(r, 3000))
const info = await page.evaluate(() => {
  const root = document.getElementById('root')
  return {
    html: (root?.innerHTML ?? ''),
    text: (document.body.innerText ?? ''),
    errors: (window.__errs ?? []).slice(0, 5),
  }
})
console.log("HTML:", info.html.slice(0, 3000))
console.log("TEXT:", JSON.stringify(info.text.slice(0, 300)))
await browser.close()
