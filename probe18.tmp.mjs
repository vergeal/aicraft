import { chromium } from './node_modules/.bun/playwright@1.60.0/node_modules/playwright/index.mjs'
const browser = await chromium.connectOverCDP('http://127.0.0.1:9333', { noDefaults: true })
const pages = browser.contexts().flatMap(c => c.pages())
const page = pages.find(p => p.url().includes('5174')) ?? pages[0]
const codes = []
page.on('response', r => { const u = r.url(); if (!u.includes('5174')) codes.push(`${r.status()} ${u.slice(0,110)}`) })
await page.reload()
await new Promise(r => setTimeout(r, 15000))
console.log([...new Set(codes)].slice(-15).join('\n'))
await browser.close()
