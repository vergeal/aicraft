import { chromium } from './node_modules/.bun/playwright@1.60.0/node_modules/playwright/index.mjs'
const browser = await chromium.connectOverCDP('http://127.0.0.1:9333', { noDefaults: true })
const pages = browser.contexts().flatMap(c => c.pages())
const page = pages.find(p => p.url().includes('5174')) ?? pages[0]
const logs = []
const failures = []
page.on('console', m => logs.push(`[${m.type()}] ${m.text()}`))
page.on('pageerror', e => logs.push(`[pageerror] ${e.message}`))
page.on('response', r => { if (r.status() >= 400) failures.push(`${r.status()} ${r.url()}`) })
await page.reload({ waitUntil: 'load' }).catch(() => {})
await new Promise(r => setTimeout(r, 15000))
const info = await page.evaluate(() => {
  const root = document.getElementById('root')
  return {
    rootChildren: root?.children.length ?? -1,
    htmlLen: root?.innerHTML.length ?? 0,
    bodyText: (document.body.innerText ?? '').slice(0, 500),
  }
})
console.log(JSON.stringify(info, null, 2))
console.log('--- 404/FAIL ---')
console.log([...new Set(failures)].slice(0, 15).join('\n'))
console.log('--- LOGS ---')
console.log(logs.filter(l => !l.includes('[debug]')).slice(-40).join('\n').slice(0, 6000))
await browser.close()
