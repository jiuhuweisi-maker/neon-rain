import { chromium } from 'playwright'
import assert from 'node:assert/strict'

const browser = await chromium.launch({ channel: 'msedge' })
const errors = []

async function run(mobile) {
  const p = await browser.newPage({
    hasTouch: mobile,
    viewport: mobile ? { width: 390, height: 844 } : { width: 1280, height: 760 }
  })
  p.on('pageerror', e => errors.push(String(e)))
  p.on('console', m => { if (m.type() === 'error') errors.push(m.text()) })

  const baseUrl = process.env.GAME_URL || 'http://127.0.0.1:5188/'
  await p.goto(baseUrl)
  await p.waitForSelector('#play:enabled', { timeout: 25000 })
  await p.waitForTimeout(350)

  // 验证首屏凑企鹅主角、AIZO 设置面板（无旧 #actor-bar、默认 9.0 850ms）
  assert.equal(await p.locator('#actor-bar').count(), 0)
  assert.equal(await p.locator('#song-panel [data-diff="simple"]').getAttribute('aria-pressed'), 'true')
  assert.equal(await p.locator('[data-len]').count(), 0)
  assert.equal(await p.innerText('.sp-duration'), 'SHORT · 1:35')
  assert.ok((await p.locator('#spd-val').innerText()).startsWith('9.0'))

  // 验证流速范围 1.0–12.0（步进 0.5）
  for (let i = 0; i < 6; i++) await p.click('#spd-inc')
  assert.ok((await p.locator('#spd-val').innerText()).startsWith('12.0'))
  for (let i = 0; i < 6; i++) await p.click('#spd-dec')
  assert.ok((await p.locator('#spd-val').innerText()).startsWith('9.0'))

  // 切换打击音效验证开关
  const ksBefore = await p.locator('#ks-toggle').getAttribute('aria-pressed')
  await p.click('#ks-toggle')
  assert.notEqual(await p.locator('#ks-toggle').getAttribute('aria-pressed'), ksBefore)
  await p.click('#ks-toggle')

  await p.click('#play')
  await p.waitForSelector('#lanes', { state: 'visible', timeout: 10000 })
  await p.waitForTimeout(550)

  if (!mobile) {
    // 桌面验证暂停 + 3-2-1 恢复 + R 键重开 + Space Flick 键
    await p.keyboard.press('Escape')
    await p.waitForSelector('#pause-modal', { state: 'visible', timeout: 3000 })
    await p.evaluate(()=>{
      const el=document.querySelector('#countdown-num')
      window.countdownTrace=[]
      const observer=new MutationObserver(()=>{
        const mode=document.body.dataset.mode
        countdownTrace.push({val:mode==='fight'?'GO':el.textContent,at:performance.now()})
        if(mode==='fight') observer.disconnect()
      })
      observer.observe(el,{childList:true})
      observer.observe(document.body,{attributes:true,attributeFilter:['data-mode']})
    })
    await p.click('#btn-resume')
    await p.waitForSelector('#countdown-overlay', { state: 'visible', timeout: 3000 })
    await p.waitForFunction(()=>document.body.dataset.mode==='fight',null,{timeout:6500})
    assert.equal(await p.evaluate(() => document.body.dataset.mode), 'fight')
    const trace=await p.evaluate(()=>window.countdownTrace)
    assert.deepEqual(trace.map(e=>e.val),['3','2','1','GO'])
    assert.ok(trace[3].at-trace[0].at>=2980)
    console.log('COUNTDOWN_MS',Math.round(trace[3].at-trace[0].at))
    await p.keyboard.press('KeyR')
    await p.waitForTimeout(300)
    await p.keyboard.press('KeyD')
    await p.keyboard.press('KeyF')
    await p.keyboard.press('KeyJ')
    await p.keyboard.press('KeyK')
    await p.keyboard.press('Space')
  } else {
    // 手机端验证多指 pointerId 并发触控 + 跨轨拖动不断条 + 上划触发 Flick
    const touchRes = await p.evaluate(() => {
      const el = document.querySelector('#lanes')
      const r = el.getBoundingClientRect()
      const mk = (type, id, frac, dy = 0) => new PointerEvent(type, {
        pointerId: id, clientX: r.left + r.width * frac, clientY: r.top + r.height * 0.5 + dy,
        bubbles: true, cancelable: true, pointerType: 'touch'
      })
      el.dispatchEvent(mk('pointerdown', 11, 0.12)) // 按住 D
      el.dispatchEvent(mk('pointerdown', 22, 0.88)) // 并发按 K
      const pressed = [...el.querySelectorAll('button')].map(b => b.classList.contains('pressed'))
      el.dispatchEvent(mk('pointermove', 11, 0.37, -28)) // D 跨轨滑向 F 并上划 Flick
      const dragged = [...el.querySelectorAll('button')].map(b => b.classList.contains('pressed'))
      el.dispatchEvent(mk('pointerup', 22, 0.88))
      const afterUp = [...el.querySelectorAll('button')].map(b => b.classList.contains('pressed'))
      el.dispatchEvent(mk('pointerup', 11, 0.37))
      return { pressed, dragged, afterUp }
    })
    assert.deepEqual(touchRes.pressed, [true, false, false, true])
    assert.deepEqual(touchRes.dragged, [false, true, false, true])
    assert.deepEqual(touchRes.afterUp, [false, true, false, false])
  }

  // 验证结算页与 localStorage 最高分
  await p.goto(baseUrl + '?inspect=1')
  await p.waitForSelector('#play:enabled', { timeout: 25000 })
  await p.evaluate(() => window.__THREE_GAME_TEST_HOOKS__.setState('result'))
  await p.waitForSelector('dialog[open]', { timeout: 5000 })
  console.log(mobile ? 'touch-result:' : 'desktop-result:', (await p.locator('dialog p').innerText()).replace(/\n/g, ' | '))
  const savedBest = await p.evaluate(() => localStorage.getItem('neon_rain_best_v2'))
  assert.ok(savedBest && savedBest.includes('simple_short'))

  await p.close()
}

try {
  await run(false)
  await run(true)
  assert.deepEqual(errors, [])
  console.log('CHECK_OK')
} finally {
  if (errors.length) console.error('ERRORS:', errors.slice(0, 5))
  await browser.close()
}
