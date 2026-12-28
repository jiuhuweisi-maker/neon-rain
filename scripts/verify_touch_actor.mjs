import { chromium } from 'playwright'
import { preview } from 'vite'
import assert from 'node:assert/strict'
import { mkdirSync } from 'node:fs'

const outDir = 'artifacts/touch-actor'
mkdirSync(outDir, { recursive: true })

const server = await preview({ preview: { host: '127.0.0.1', port: 0 } })
const port = server.httpServer.address().port
const url = `http://127.0.0.1:${port}/?inspect=1`
const browser = await chromium.launch(process.env.CHROMIUM_PATH
  ? { executablePath: process.env.CHROMIUM_PATH, args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] }
  : { channel: 'msedge' })

try {
  // 1. Matina 四状态朝向与头像验收（桌面 + 移动横竖屏）
  const p0 = await browser.newPage({ viewport: { width: 960, height: 540 } })
  const errors = []
  p0.on('pageerror', e => errors.push(String(e)))
  await p0.goto(url)
  await p0.waitForSelector('#play:enabled')
  await p0.click('#play')
  await p0.waitForSelector('#actor:enabled')
  await p0.click('[data-actor="matina"]')
  await p0.waitForFunction(() => window.__THREE_GAME_DIAGNOSTICS__?.actor === 'matina')
  await p0.waitForTimeout(420)
  const matInfo = await p0.evaluate(() => window.__THREE_GAME_DIAGNOSTICS__.character)
  assert.equal(matInfo.id, 'matina')
  assert.ok(Math.abs(matInfo.floor) < 0.01 && matInfo.textured > 0)
  await p0.screenshot({ path: `${outDir}/matina-select.png` })

  for (const [st, shot] of [['intro-hey', 'matina-intro'], ['active-play', 'matina-fight'], ['result', 'matina-result']]) {
    await p0.evaluate(s => window.__THREE_GAME_TEST_HOOKS__.setState(s), st)
    await p0.waitForTimeout(st === 'result' ? 750 : 220)
    await p0.screenshot({ path: `${outDir}/${shot}.png` })
  }
  await p0.close()

  // 2. 移动端横竖屏 + 荣耀 PPG_AN00 逻辑视口 + 窄屏：3D 投影热区 100% 映射 + 判定线与角色重合 + 横屏大轨道 + 多点/双押/长条/斜上滑 + 角色跟随
  const viewports = [
    ['ppg-land-800x361', 800, 361],
    ['ppg-port-361x800', 361, 800],
    ['portrait-390x844', 390, 844],
    ['portrait-412x915', 412, 915],
    ['landscape-844x390', 844, 390],
    ['narrow-320x568', 320, 568]
  ]

  for (const [label, width, height] of viewports) {
    const p = await browser.newPage({ viewport: { width, height }, hasTouch: true, isMobile: true })
    p.on('pageerror', e => errors.push(`${label}: ${e}`))
    await p.goto(url)
    await p.waitForSelector('#play:enabled')
    await p.click('#play')
    await p.waitForSelector('#actor:enabled')
    await p.click('[data-actor="matina"]')
    await p.waitForFunction(() => window.__THREE_GAME_DIAGNOSTICS__?.actor === 'matina')

    const report = await p.evaluate(async () => {
      const api = window.__THREE_GAME_TEST_HOOKS__
      const zone = document.querySelector('#touch-zone')
      const lanesEl = document.querySelector('#lanes')
      const tick = () => new Promise(r => requestAnimationFrame(r))
      const ticks = async n => { for (let i = 0; i < n; i++) await tick() }

      // 先切入稳态战斗以拿到真实 3D 投影坐标
      await api.setState('active-play')
      await ticks(3)
      const proj = api.projectedLayout()
      const layout = api.touchLayout()
      const lanesRect = lanesEl.getBoundingClientRect()

      // 验证 A：判定环 4 个中心、判定环上方 32px、判定环与键槽中段（若两者分离）、底部键槽中心均 100% 映射且可被 #touch-zone 接住
      const probeRows = [
        { name: 'judge', dy: 0 },
        { name: 'aboveJudge', dy: -32 },
        ...(lanesRect.top - layout.judgeY > 40 ? [{ name: 'midLower', y: (layout.judgeY + lanesRect.top) * 0.5 }] : []),
        { name: 'bottomBtn', y: lanesRect.top + lanesRect.height * 0.5 }
      ]
      const mapping = {}
      for (const row of probeRows) {
        mapping[row.name] = []
        for (let l = 0; l < 4; l++) {
          const [px, py] = proj.end[l]
          const testY = row.y !== undefined ? row.y : (py + row.dy)
          let testX = px
          if (row.name === 'bottomBtn') {
            testX = lanesRect.left + lanesRect.width * (l + 0.5) / 4
          } else if (row.name === 'midLower') {
            // 在中段用射线算出该高度视觉轨道中心
            const m = api.mapTouchPoint(lanesRect.left + lanesRect.width * 0.5, testY)
            testX = m.left + m.laneW * (l + 0.5)
          }
          const hitEl = document.elementFromPoint(testX, testY)
          const mapped = api.mapTouchPoint(testX, testY).lane
          const covered = !!(hitEl && (hitEl === zone || zone.contains(hitEl)))
          mapping[row.name].push({ expected: l, mapped, covered, x: Math.round(testX), y: Math.round(testY) })
        }
      }

      // 辅助：直接在 3D 判定线位置派发 touch 事件到 #touch-zone
      const sendAtJudge = (type, id, lane, dx = 0, dy = 0) => {
        const [px, py] = proj.end[lane]
        const target = document.elementFromPoint(px + dx, py + dy) || zone
        target.dispatchEvent(new PointerEvent('pointer' + type, {
          pointerType: 'touch', pointerId: id,
          clientX: px + dx, clientY: py + dy,
          bubbles: true, cancelable: true
        }))
      }

      // 验证 B：在判定线上直接打单点、双押、长条+另手陪打、斜向上滑 Flick
      let step = await api.startInputTest('hard')
      const notes = api.getEvents()
      const ms = (api.noteTargetSec({ at: 1 }) - api.noteTargetSec({ at: 0 })) * 1000
      const settle = at => { step(at * ms - 50); step(at * ms); step(at * ms) }

      // B1. 双押（0+3 或 1+2）在判定线直接双指同时按 + 检查角色落在两轨中点且先后抬指不抽搐
      const [a, b] = notes.filter(n => n.type === 'tap' && notes.some(m => m.at === n.at && m.lane !== n.lane && m.type === 'tap'))
      settle(a.at)
      let base = api.hitSnapshot()
      sendAtJudge('down', 101, a.lane)
      sendAtJudge('down', 102, b.lane)
      const pairPerf = api.hitSnapshot().perfect - base.perfect
      const pairPointers = api.mobileSnapshot().pointers
      const expectedMid = (a.lane + b.lane) * 0.5
      await ticks(4)
      const midLaneWhileHeld = window.__THREE_GAME_DIAGNOSTICS__.lane
      const midRailWhileHeld = window.__THREE_GAME_DIAGNOSTICS__.rail
      // 模拟单指早 25ms 抬起，验证角色不会猛甩去另一轨
      sendAtJudge('up', 101, a.lane)
      await ticks(2)
      const laneAfterFirstUp = window.__THREE_GAME_DIAGNOSTICS__.lane
      sendAtJudge('up', 102, b.lane)
      const pointersClear = api.mobileSnapshot().pointers

      // B2. 长条按住 + 微颤不误松 + 另手在判定线点击陪打
      step = await api.startInputTest('hard')
      const h = notes.find(n => n.type === 'hold' && notes.some(m => m.at > n.at && m.at < n.at + n.duration && m.type === 'tap'))
      const other = notes.find(m => m.at > h.at && m.at < h.at + h.duration && m.type === 'tap')
      settle(h.at)
      base = api.hitSnapshot()
      sendAtJudge('down', 201, h.lane)
      sendAtJudge('move', 201, h.lane, 4, 2) // 轻微抖动不断条
      step(other.at * ms)
      sendAtJudge('down', 202, other.lane)
      sendAtJudge('up', 202, other.lane)
      const holdStillHeld = api.mobileSnapshot().held[h.lane]
      step((h.at + h.duration) * ms + 1)
      sendAtJudge('up', 201, h.lane)
      const holdPerf = api.hitSnapshot().perfect - base.perfect

      // B3. 斜向上滑 Flick（先微压 5px，再 45° 斜上滑 28px）直接在判定线上滑
      step = await api.startInputTest('hard')
      const f = notes.find(n => n.type === 'flick')
      settle(f.at)
      base = api.hitSnapshot()
      sendAtJudge('down', 301, f.lane, 0, 0)
      sendAtJudge('move', 301, f.lane, 3, 5)     // 先轻微向下压 5px
      sendAtJudge('move', 301, f.lane, 14, -22)  // 再斜向上滑（dy = 27, dx = 14）
      sendAtJudge('up', 301, f.lane, 16, -28)
      const flickSnap = api.hitSnapshot()
      const flickPerf = flickSnap.perfect - base.perfect
      const flickExtraBad = flickSnap.extraBad - base.extraBad

      // 验证 C：角色跟手横移（依次点 0, 3, 1, 2 轨）+ 全轨视野不越界 & 不遮挡判定环
      await api.setState('active-play')
      await ticks(3)
      const waitMs = async msWait => {
        const until = performance.now() + msWait
        while (performance.now() < until) await tick()
      }
      const followSamples = []
      for (const targetLane of [0, 3, 1, 2]) {
        sendAtJudge('down', 400 + targetLane, targetLane)
        await waitMs(140)
        const d = window.__THREE_GAME_DIAGNOSTICS__
        const clr = api.clearance()
        followSamples.push({
          targetLane,
          lane: d.lane,
          rail: Number(d.rail.toFixed(3)),
          gap: Number(clr.gap.toFixed(1)),
          footDeltaY: Number(clr.footDeltaY.toFixed(1)),
          inView: clr.inView,
          notesOverActor: clr.notesOverActor
        })
        sendAtJudge('up', 400 + targetLane, targetLane)
        await ticks(2)
      }

      // 跳劈峰值遮挡与视野检查
      await api.setState('flick-impact')
      await ticks(2)
      const flickClr = api.clearance()
      const flickGap = Number(flickClr.gap.toFixed(1))

      return {
        viewport: [innerWidth, innerHeight],
        lanesRect: { x: Math.round(lanesRect.x), y: Math.round(lanesRect.y), w: Math.round(lanesRect.width), h: Math.round(lanesRect.height) },
        judgeY: Math.round(layout.judgeY),
        judgeW: Math.round(layout.judgeWidth),
        touchTop: layout.top,
        mapping,
        pair: { pairPerf, pairPointers, pointersClear, expectedMid, midLaneWhileHeld, midRailWhileHeld: Number(midRailWhileHeld.toFixed(2)), laneAfterFirstUp },
        hold: { holdStillHeld, holdPerf },
        flick: { flickPerf, flickExtraBad },
        followSamples,
        flickGap,
        flickInView: flickClr.inView
      }
    })

    console.log(`\n=== ${label} ===`)
    console.log(JSON.stringify(report))

    // 严格断言
    for (const [rowName, items] of Object.entries(report.mapping)) {
      for (const it of items) {
        assert.equal(it.mapped, it.expected, `${label} ${rowName} lane ${it.expected} mapped to ${it.mapped}`)
        assert.equal(it.covered, true, `${label} ${rowName} lane ${it.expected} not covered by #touch-zone`)
      }
    }
    assert.equal(report.pair.pairPerf, 2, `${label} pair perfect`)
    assert.equal(report.pair.pairPointers, 2, `${label} pair pointers`)
    assert.equal(report.pair.pointersClear, 0, `${label} pointers clear`)
    assert.equal(report.pair.midLaneWhileHeld, report.pair.expectedMid, `${label} chord midpoint lock`)
    assert.equal(report.pair.laneAfterFirstUp, report.pair.expectedMid, `${label} no twitch on first finger release`)
    assert.equal(report.hold.holdStillHeld, true, `${label} hold maintained`)
    assert.equal(report.hold.holdPerf, 2, `${label} hold + counter tap`)
    assert.equal(report.flick.flickPerf, 1, `${label} angled flick perfect`)
    assert.equal(report.flick.flickExtraBad, 0, `${label} flick zero extra bad`)
    for (const s of report.followSamples) {
      assert.equal(s.lane, s.targetLane, `${label} follow lane ${s.targetLane}`)
      assert.ok(Math.abs(s.rail - s.targetLane) < 0.15, `${label} rail converged ${s.rail} -> ${s.targetLane}`)
      assert.ok(Math.abs(s.footDeltaY) <= 32, `${label} actor feet aligned with judge line: ${s.footDeltaY}`)
      assert.equal(s.notesOverActor, true, `${label} notes render cleanly above actor`)
      assert.equal(s.inView, true, `${label} actor stayed inside viewport at lane ${s.targetLane}`)
    }
    if (width > height) {
      assert.ok(report.judgeW >= width * 0.52, `${label} landscape track wide enough: ${report.judgeW}/${width}`)
    } else {
      assert.ok(report.judgeW >= width * 0.85, `${label} portrait track wide enough: ${report.judgeW}/${width}`)
    }
    assert.ok(report.flickGap > 0 && report.flickInView, `${label} flick jump visible and safe`)

    // 拍下横竖屏实机对战图（Lane 0、双押中轴）供视觉复核
    await p.evaluate(async () => {
      const api = window.__THREE_GAME_TEST_HOOKS__
      await api.setState('active-play')
      const [px, py] = api.projectedLayout().end[0]
      document.elementFromPoint(px, py).dispatchEvent(new PointerEvent('pointerdown', { pointerType: 'touch', pointerId: 900, clientX: px, clientY: py, bubbles: true, cancelable: true }))
      for (let i = 0; i < 14; i++) await new Promise(r => requestAnimationFrame(r))
    })
    await p.screenshot({ path: `${outDir}/${label}-lane0.png` })

    await p.evaluate(async () => {
      const api = window.__THREE_GAME_TEST_HOOKS__
      const [px3, py3] = api.projectedLayout().end[3]
      document.elementFromPoint(px3, py3).dispatchEvent(new PointerEvent('pointerdown', { pointerType: 'touch', pointerId: 901, clientX: px3, clientY: py3, bubbles: true, cancelable: true }))
      for (let i = 0; i < 14; i++) await new Promise(r => requestAnimationFrame(r))
    })
    await p.screenshot({ path: `${outDir}/${label}-chord-mid.png` })
    await p.close()
  }

  assert.deepEqual(errors, [])
  console.log('\nTOUCH_ACTOR_OK')
} finally {
  await browser.close()
  await server.close()
}
