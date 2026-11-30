import { chromium } from './node_modules/.bun/playwright@1.60.0/node_modules/playwright/index.mjs'
const browser = await chromium.connectOverCDP('http://127.0.0.1:9333', { noDefaults: true })
const pages = browser.contexts().flatMap(c => c.pages())
const page = pages.find(p => p.url().includes('5174')) ?? pages[0]
const errs = []
page.on('console', m => { const t = m.text(); if (m.type() === 'error' && !t.includes('404') && !t.includes('[debug]')) errs.push(t.slice(0, 600)) })
page.on('pageerror', e => errs.push('pageerror: ' + (e.stack ?? e.message).slice(0, 800)))
await page.reload()
await new Promise(r => setTimeout(r, 30000))
const info = await page.evaluate(() => ({
  len: document.getElementById('root')?.innerHTML.length,
  comps: [...document.querySelectorAll('[data-component],[data-slot]')].map(n => n.getAttribute('data-component') ?? n.getAttribute('data-slot')).slice(0, 25),
  text: (document.body.innerText ?? '').slice(0, 300),
}))
console.log(JSON.stringify(info, null, 1))
console.log('--- ERRS ---')
console.log(errs.slice(-6).join('\n---\n').slice(0, 3000))
await page.screenshot({ path: '/tmp/app2.png' })
await browser.close()
