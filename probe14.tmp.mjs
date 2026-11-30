import { chromium } from './node_modules/.bun/playwright@1.60.0/node_modules/playwright/index.mjs'
import { writeFileSync } from 'node:fs'
const browser = await chromium.connectOverCDP('http://127.0.0.1:9333', { noDefaults: true })
const pages = browser.contexts().flatMap(c => c.pages())
const page = pages.find(p => p.url().includes('5174')) ?? pages[0]
const html = await page.evaluate(() => document.getElementById('root')?.innerHTML ?? '')
writeFileSync('/tmp/root.html', html)
const data = await page.evaluate(() => {
  const nodes = [...document.querySelectorAll('[data-component]')].map(n => n.getAttribute('data-component'))
  return { components: nodes, anims: document.getAnimations().map(a => a.animationName + ':' + a.playState) }
})
console.log(JSON.stringify(data, null, 1))
console.log('len', html.length)
await browser.close()
