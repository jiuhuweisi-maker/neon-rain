import assert from 'node:assert/strict'
import { chromium } from 'playwright'

const url = process.env.GAME_URL || 'http://127.0.0.1:5188/?inspect=1'
const browser = await chromium.launch({ channel: 'msedge' })

try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } })
  const errors = []
  page.on('pageerror', e => errors.push(String(e)))
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()) })

  await page.goto(url, { waitUntil: 'load' })
  await page.waitForSelector('#play:enabled', { timeout: 25000 })

  // 使用真实 AudioContext 时钟验证自动精准按键中位误差接近 0ms
  const res = await page.evaluate(async () => {
    const hooks = window.__THREE_GAME_TEST_HOOKS__
    hooks.setSpeed(9.0)
    await hooks.startRealSyncTest()
    const events = hooks.getEvents().slice(0, 28)
    const keyCodes = ['KeyD', 'KeyF', 'KeyJ', 'KeyK']
    const deltas = [], lateInputs = []
    let p = 0, g = 0, ok = 0, miss = 0

    for (const n of events) {
      const targetSec = hooks.noteTargetSec(n)
      // 高精度等待直至接近理论时间戳
      await new Promise(resolve => {
        function wait() {
          const rem = (targetSec - hooks.getClockElapsedSec()) * 1000
          if (rem <= 1.2) return resolve()
          if (rem > 14) setTimeout(wait, rem - 8)
          else requestAnimationFrame(wait)
        }
        wait()
      })
      const lag = Math.round(1000*(hooks.getClockElapsedSec()-targetSec))
      if(Math.abs(lag)>30) lateInputs.push({targetSec,lag})
      const code = keyCodes[n.lane]
      window.dispatchEvent(new KeyboardEvent('keydown', { code, bubbles: true }))
      const release = () => window.dispatchEvent(new KeyboardEvent('keyup', { code, bubbles: true }))
      if (n.duration) setTimeout(release, 1000 * (hooks.noteTargetSec({at:n.at+n.duration}) - targetSec))
      else release()
      const d = hooks.hitSnapshot()
      if (d.judged === deltas.length + 1 && typeof d.lastHitMs === 'number') {
        deltas.push(d.lastHitMs)
      }
    }
    const diag = {...window.__THREE_GAME_DIAGNOSTICS__, ...hooks.hitSnapshot()}
    p = diag.perfect; g = diag.great; ok = diag.good; miss = diag.miss
    deltas.sort((a, b) => a - b)
    const median = deltas.length ? deltas[Math.floor(deltas.length / 2)] : 999
    const mean = deltas.length ? deltas.reduce((s, v) => s + v, 0) / deltas.length : 999
    const absSorted = deltas.map(Math.abs).sort((a, b) => a - b)
    const p95Abs = absSorted.length ? absSorted[Math.floor(absSorted.length * 0.95)] : 999
    const maxAbs = absSorted.length ? absSorted[absSorted.length - 1] : 999
    return {
      count: deltas.length, lateInputs,
      minMs: deltas[0],
      maxMs: deltas.at(-1),
      medianMs: median,
      meanMs: Number(mean.toFixed(2)),
      p95AbsMs: p95Abs,
      maxAbsMs: maxAbs,
      perfect: p, great: g, good: ok, miss,
      perfectRate: Number(((p / Math.max(1, p + g + ok + miss)) * 100).toFixed(1)),
      syncInfo: diag.sync
    }
  })

  console.log('=== 自动精准打击同步自检 (shinjuku-10) ===')
  console.log(JSON.stringify(res, null, 2))
  assert.equal(errors.length, 0, `存在运行时错误: ${errors.join('; ')}`)
  assert.ok(res.count === 28, `采样音符不足: ${res.count}`)
  assert.ok(Math.abs(res.medianMs) <= 8, `中位误差应 <= 8ms，实测 ${res.medianMs}ms`)
  assert.ok(res.perfectRate >= 95, `Perfect 率应 >= 95%，实测 ${res.perfectRate}%`)
  console.log(`SYNC_OK: median=${res.medianMs}ms, mean=${res.meanMs}ms, p95Abs=${res.p95AbsMs}ms, perfectRate=${res.perfectRate}%`)
} finally {
  await browser.close()
}
