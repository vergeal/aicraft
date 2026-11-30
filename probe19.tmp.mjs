import { chromium } from './node_modules/.bun/playwright@1.60.0/node_modules/playwright/index.mjs'
const browser = await chromium.connectOverCDP('http://127.0.0.1:9333', { noDefaults: true })
const pages = browser.contexts().flatMap(c => c.pages())
const page = pages.find(p => p.url().includes('5174')) ?? pages[0]
await page.reload()
await new Promise(r => setTimeout(r, 18000))
const info = await page.evaluate(() => ({
  len: document.getElementById('root')?.innerHTML.length,
  comps: [...document.querySelectorAll('[data-component],[data-slot]')].map(n => n.getAttribute('data-component') ?? n.getAttribute('data-slot')).slice(0, 20),
  text: (document.body.innerText ?? '').slice(0, 400),
}))
console.log(JSON.stringify(info, null, 1))
await page.screenshot({ path: '/tmp/app.png', fullPage: false })
await browser.close()
