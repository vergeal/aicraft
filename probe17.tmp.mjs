import { chromium } from './node_modules/.bun/playwright@1.60.0/node_modules/playwright/index.mjs'
const browser = await chromium.connectOverCDP('http://127.0.0.1:9333', { noDefaults: true })
const pages = browser.contexts().flatMap(c => c.pages())
const page = pages.find(p => p.url().includes('5174')) ?? pages[0]
const logs = []
page.on('console', m => { const t = m.text(); if (!t.includes('[debug]')) logs.push(`[${m.type()}] ${t}`) })
page.on('pageerror', e => logs.push(`[pageerror] ${e.stack ?? e.message}`))
await page.reload()
await new Promise(r => setTimeout(r, 25000))
const btn = page.getByText('错误详情').first()
await btn.click({ timeout: 3000 }).catch(() => {})
await new Promise(r => setTimeout(r, 800))
const detail = await page.evaluate(() => (document.body.innerText ?? '').slice(0, 3000))
console.log('=== DETAIL ===')
console.log(detail)
console.log('=== LOGS ===')
console.log(logs.filter(l => l.includes('error') || l.includes('pageerror')).slice(-8).join('\n').slice(0, 4000))
await browser.close()
