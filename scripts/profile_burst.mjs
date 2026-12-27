import { chromium } from 'playwright'
import { mkdirSync, writeFileSync } from 'node:fs'
import path from 'node:path'

const args = process.argv.slice(2)
const outIdx = args.indexOf('--out')
const outPath = outIdx >= 0 && args[outIdx + 1] ? args[outIdx + 1] : 'artifacts/shinjuku-06/profile.json'
const url = process.env.GAME_URL || 'http://127.0.0.1:5188/?inspect=1'

mkdirSync(path.dirname(outPath), { recursive: true })

function pct(sorted, p) {
  if (!sorted.length) return 0
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.floor(sorted.length * p)))
  return Number(sorted[idx].toFixed(2))
}

async function profileTier(browser, tier) {
  const mobile = tier === 'mobile'
  const page = await browser.newPage({
    hasTouch: mobile,
    viewport: mobile ? { width: 390, height: 844 } : { width: 1280, height: 720 },
    deviceScaleFactor: mobile ? 2 : 1
  })
  const errors = []
  page.on('pageerror', e => errors.push(String(e)))
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()) })

  await page.goto(url, { waitUntil: 'load' })
  await page.waitForSelector('#play:enabled', { timeout: 25000 })
  await page.waitForTimeout(300)

  // 切到高难模式并进入爆发段（兼容 shinjuku-05 与 shinjuku-06）
  await page.evaluate(() => {
    document.querySelector('#song-panel [data-diff="hard"]')?.click()
  })
  await page.evaluate(async () => {
    try {
      await window.__THREE_GAME_TEST_HOOKS__.setState('hard-burst')
    } catch {
      await window.__THREE_GAME_TEST_HOOKS__.setState('active-play')
    }
    window.__THREE_GAME_TEST_HOOKS__.setPausedForScreenshot?.(false)
  })

  // 在浏览器内连续采样 4 秒 rAF 帧耗时 + 模拟高频击键触发粒子/刀光/DOM 刷新
  const result = await page.evaluate(async () => {
    const frames = []
    const diagSamples = []
    const keyCycle = ['KeyD', 'KeyF', 'KeyJ', 'KeyK']
    let k = 0
    const start = performance.now()
    let prev = start
    const duration = 3800

    await new Promise(resolve => {
      function tick(now) {
        const dt = now - prev
        prev = now
        if (now - start > 180) { // 跳过首帧预热
          frames.push(dt)
          const d = window.__THREE_GAME_DIAGNOSTICS__
          if (d?.renderer) {
            diagSamples.push({
              calls: d.renderer.calls,
              triangles: d.renderer.triangles,
              geometries: d.renderer.geometries,
              textures: d.renderer.textures,
              programs: d.renderer.programs,
              dpr: d.renderer.dpr
            })
          }
          // 模拟 ~10 NPS 高频打击脉冲
          if (frames.length % 6 === 0) {
            const code = keyCycle[k % 4]; k++
            window.dispatchEvent(new KeyboardEvent('keydown', { code, bubbles: true }))
            window.dispatchEvent(new KeyboardEvent('keyup', { code, bubbles: true }))
          }
        }
        if (now - start >= duration) return resolve()
        requestAnimationFrame(tick)
      }
      requestAnimationFrame(tick)
    })

    const heapMB = performance.memory ? Number((performance.memory.usedJSHeapSize / (1024 * 1024)).toFixed(2)) : null
    const gl = document.querySelector('canvas')?.getContext('webgl2') || document.querySelector('canvas')?.getContext('webgl')
    const dbg = gl?.getExtension('WEBGL_debug_renderer_info')
    const gpu = dbg ? gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) : (gl ? gl.getParameter(gl.RENDERER) : null)
    return { frames, diagSamples, heapMB, gpu }
  })

  await page.close()

  const sorted = [...result.frames].sort((a, b) => a - b)
  const avgMs = sorted.reduce((s, v) => s + v, 0) / Math.max(1, sorted.length)
  const p95Ms = pct(sorted, 0.95)
  const p99Ms = pct(sorted, 0.99)
  const maxMs = sorted.length ? Number(sorted[sorted.length - 1].toFixed(2)) : 0
  const callsArr = result.diagSamples.map(d => d.calls)
  const trisArr = result.diagSamples.map(d => d.triangles)
  const last = result.diagSamples.at(-1) || {}

  return {
    tier,
    gpu: result.gpu,
    sampleFrames: sorted.length,
    avgFrameMs: Number(avgMs.toFixed(2)),
    p95FrameMs: p95Ms,
    p99FrameMs: p99Ms,
    maxFrameMs: maxMs,
    avgFps: Number((1000 / Math.max(0.1, avgMs)).toFixed(1)),
    minFpsP99: Number((1000 / Math.max(0.1, p99Ms)).toFixed(1)),
    avgCalls: Math.round(callsArr.reduce((s, v) => s + v, 0) / Math.max(1, callsArr.length)),
    peakCalls: callsArr.length ? Math.max(...callsArr) : 0,
    peakTriangles: trisArr.length ? Math.max(...trisArr) : 0,
    geometries: last.geometries ?? 0,
    textures: last.textures ?? 0,
    programs: last.programs ?? 0,
    dpr: last.dpr ?? 0,
    jsHeapMB: result.heapMB,
    errors
  }
}

const browser = await chromium.launch({ channel: 'msedge' })
try {
  const desktop = await profileTier(browser, 'desktop')
  const mobile = await profileTier(browser, 'mobile')
  const report = {
    capturedAt: new Date().toISOString(),
    url,
    desktop,
    mobile
  }
  writeFileSync(outPath, JSON.stringify(report, null, 2), 'utf-8')
  console.log('=== PROFILE SAVED:', outPath, '===')
  console.log('DESKTOP:', JSON.stringify(desktop))
  console.log('MOBILE: ', JSON.stringify(mobile))
} finally {
  await browser.close()
}
