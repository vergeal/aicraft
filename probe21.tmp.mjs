import { chromium } from './node_modules/.bun/playwright@1.60.0/node_modules/playwright/index.mjs'
const browser = await chromium.connectOverCDP('http://127.0.0.1:9333', { noDefaults: true })
const pages = browser.contexts().flatMap(c => c.pages())
const page = pages.find(p => p.url().includes('5174')) ?? pages[0]
const errs = []
page.on('console', m => { const t = m.text(); if (m.type() === 'error' && t.includes('Invalid hook call')) errs.push(t.slice(0, 2500)) })
await page.reload()
await new Promise(r => setTimeout(r, 25000))
console.log(errs.slice(0, 3).join('\n===========\n'))
await browser.close()
