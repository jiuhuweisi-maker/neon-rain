import { chromium } from 'playwright'
import { spawn } from 'node:child_process'
import { mkdirSync } from 'node:fs'

const outDir = 'artifacts/penguin-preview'
mkdirSync(outDir, { recursive: true })

// 启动临时 vite dev server 专用于预览页截图
const srv = spawn('npx.cmd', ['vite', '--host', '127.0.0.1', '--port', '5191', '--strictPort'], {
  cwd: process.cwd(),
  shell: true,
  stdio: 'ignore'
})

async function waitForServer(url, ms = 15000) {
  const start = Date.now()
  while (Date.now() - start < ms) {
    try {
      const r = await fetch(url)
      if (r.ok) return
    } catch {}
    await new Promise(r => setTimeout(r, 250))
  }
  throw new Error('Preview server timeout')
}

const url = 'http://127.0.0.1:5191/penguin-preview.html'
let browser
try {
  await waitForServer(url)
  browser = await chromium.launch({ channel: 'msedge' })
  const page = await browser.newPage({ viewport: { width: 960, height: 720 } })
  const errors = []
  page.on('pageerror', e => errors.push(String(e)))
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()) })

  await page.goto(url)
  await page.waitForFunction(() => !!window.__PREVIEW_READY__, { timeout: 20000 })
  const meta = await page.evaluate(() => window.__PREVIEW_READY__)
  console.log('PREVIEW_READY:', meta)

  await page.waitForTimeout(350)
  await page.evaluate(() => window.__PREVIEW__.setView('front'))
  await page.waitForTimeout(250)
  await page.screenshot({ path: `${outDir}/01-front.png` })

  await page.evaluate(() => window.__PREVIEW__.setView('side'))
  await page.waitForTimeout(250)
  await page.screenshot({ path: `${outDir}/02-side.png` })

  await page.evaluate(() => window.__PREVIEW__.setView('back'))
  await page.waitForTimeout(250)
  await page.screenshot({ path: `${outDir}/03-back.png` })

  await page.evaluate(() => {
    window.__PREVIEW__.setView('front')
    window.__PREVIEW__.toggleGlasses(true)
    window.__PREVIEW__.triggerHey()
  })
  await page.waitForTimeout(320)
  await page.screenshot({ path: `${outDir}/04-hey-bubble.png` })

  console.log('PREVIEW_ERRORS:', errors)
} finally {
  if (browser) await browser.close()
  srv.kill()
}
