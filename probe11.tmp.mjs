import { chromium } from './node_modules/.bun/playwright@1.60.0/node_modules/playwright/index.mjs'
const browser = await chromium.connectOverCDP('http://127.0.0.1:9333', { noDefaults: true })
const pages = browser.contexts().flatMap(c => c.pages())
const page = pages.find(p => p.url().includes('5174')) ?? pages[0]
const logs = []
page.on('console', m => logs.push(`[${m.type()}] ${m.text()}`))
page.on('pageerror', e => logs.push(`[pageerror] ${e.message}`))
await page.reload().catch(() => {})
await new Promise(r => setTimeout(r, 12000))
const info = await page.evaluate(() => {
  const root = document.getElementById('root')
  return {
    url: location.href,
    rootChildren: root?.children.length ?? -1,
    htmlLen: root?.innerHTML.length ?? 0,
    htmlHead: (root?.innerHTML ?? '').slice(0, 600),
    bodyText: (document.body.innerText ?? '').slice(0, 400),
  }
})
console.log(JSON.stringify(info, null, 2))
console.log('--- LOGS ---')
console.log(logs.filter(l => !l.includes('[debug]')).slice(-60).join('\n'))
await browser.close()
