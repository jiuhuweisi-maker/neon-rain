import { chromium } from 'playwright'
import { mkdirSync } from 'node:fs'

const out = 'artifacts/shinjuku-10/shots'
mkdirSync(out, { recursive: true })
const url = process.env.GAME_URL || 'http://127.0.0.1:5188/'
const browser = await chromium.launch({ channel: 'msedge' })
const errors = []

try {
  const p = await browser.newPage({ viewport: { width: 1280, height: 760 } })
  p.on('pageerror', e => errors.push(String(e)))
  p.on('console', m => { if (m.type() === 'error') errors.push(m.text()) })

  await p.goto(url + '?inspect=1')
  await p.waitForSelector('#play:enabled', { timeout: 25000 })
  await p.waitForTimeout(350)

  await p.screenshot({ path: `${out}/00-home.png` })
  await p.click('[data-diff="hard"]')
  // 对比 1：同一拍位 Speed 6.0 (1300ms 提前时间)
  await p.evaluate(async () => {
    window.__THREE_GAME_TEST_HOOKS__.setSpeed(6.0)
    await window.__THREE_GAME_TEST_HOOKS__.setState('hard-burst')
  })
  await p.waitForTimeout(240)
  await p.screenshot({ path: `${out}/01-speed-6.0.png` })

  // 对比 2：同一拍位 Speed 10.0 (700ms 提前时间，间距显著拉开、远近均匀)
  await p.evaluate(async () => {
    window.__THREE_GAME_TEST_HOOKS__.setSpeed(10.0)
    await window.__THREE_GAME_TEST_HOOKS__.setState('hard-burst')
  })
  await p.waitForTimeout(240)
  await p.screenshot({ path: `${out}/02-speed-10.0.png` })

  // 3：默认 Speed 10.0 (700ms) 高难爆发段（双押白连线、紫粉折线光束、D/F/J/K 四圈上方零企鹅遮挡）
  await p.evaluate(async () => {
    window.__THREE_GAME_TEST_HOOKS__.setSpeed(10.0)
    await window.__THREE_GAME_TEST_HOOKS__.setState('hard-burst')
  })
  await p.waitForTimeout(240)
  await p.screenshot({ path: `${out}/03-hard-burst-clean.png` })

  await p.close()

  // 4：手机 390x844 高难爆发段
  const m = await browser.newPage({ hasTouch: true, viewport: { width: 390, height: 844 } })
  m.on('pageerror', e => errors.push(String(e)))
  m.on('console', msg => { if (msg.type() === 'error') errors.push(msg.text()) })
  await m.goto(url + '?inspect=1')
  await m.waitForSelector('#play:enabled', { timeout: 25000 })
  await m.click('[data-diff=hard]')
  await m.evaluate(async () => {
    window.__THREE_GAME_TEST_HOOKS__.setSpeed(10.0)
    await window.__THREE_GAME_TEST_HOOKS__.setState('hard-burst')
  })
  await m.waitForTimeout(240)
  await m.screenshot({ path: `${out}/04-hard-burst-mobile.png` })
  await m.close()

  console.log('SHOTS_OK', { errors })
  if (errors.length) process.exitCode = 1
} finally {
  await browser.close()
}
