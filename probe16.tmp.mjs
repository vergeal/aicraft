import { chromium } from './node_modules/.bun/playwright@1.60.0/node_modules/playwright/index.mjs'
const browser = await chromium.connectOverCDP('http://127.0.0.1:9333', { noDefaults: true })
const pages = browser.contexts().flatMap(c => c.pages())
const page = pages.find(p => p.url().includes('5174')) ?? pages[0]
const logs = []
page.on('console', m => { const t = m.text(); if (t.includes('[debug]')) logs.push(t) })
await page.reload()
await new Promise(r => setTimeout(r, 30000))
console.log(logs.slice(-6).join('\n').slice(0, 2000))
const info = await page.evaluate(() => ({
  len: document.getElementById('root')?.innerHTML.length,
  comps: [...document.querySelectorAll('[data-component]')].map(n => n.getAttribute('data-component')).slice(0, 12),
  text: (document.body.innerText ?? '').slice(0, 200),
}))
console.log(JSON.stringify(info))
await browser.close()
