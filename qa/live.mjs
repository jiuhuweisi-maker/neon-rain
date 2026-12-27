// Record the game's canvas + DOM through Chromium's compositor. The audio tap
// is game-only, connected to the same Web Audio master as the speakers.
import { chromium } from 'playwright'
import { chart } from '../score.js'
import { mkdirSync, writeFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'

const mobile = process.argv.includes('--touch')
const id = mobile ? 'touch' : 'run'
const out = 'artifacts/' + id
mkdirSync(out, { recursive: true })
const browser = await chromium.launch({ channel: 'msedge' })
const p = await browser.newPage({
  viewport: mobile ? { width: 390, height: 844 } : { width: 1280, height: 720 },
  hasTouch: mobile
})
const errors = []
p.on('pageerror', e => errors.push(String(e)))
p.on('console', m => { if (m.type() === 'error') errors.push(m.text()) })

try {
  await p.addInitScript(() => {
    const original = AudioNode.prototype.connect
    AudioNode.prototype.connect = function (dest, ...rest) {
      if (dest === this.context.destination && !window.recording) {
        const tap = this.context.createMediaStreamDestination()
        original.call(this, tap)
        const rec = window.recording = new MediaRecorder(tap.stream, { mimeType: 'audio/webm;codecs=opus' })
        window.soundStart = Date.now()
        window.audioChunks = []
        rec.ondataavailable = e => window.audioChunks.push(e.data)
        rec.start()
      }
      return original.call(this, dest, ...rest)
    }
    window.performanceSamples = []
    function frame(t) {
      const d = window.__THREE_GAME_DIAGNOSTICS__
      if (d?.mode === 'fight') window.performanceSamples.push([t, d.beat, d.combo, d.renderer.calls, d.renderer.triangles, d.freeze, d.jump, d.slashT, d.rail])
      requestAnimationFrame(frame)
    }
    requestAnimationFrame(frame)
  })
  await p.goto('http://127.0.0.1:5188/')
  await p.waitForSelector('#play:enabled', { timeout: 25000 })
  await p.waitForTimeout(600)
  const session = await p.context().newCDPSession(p)
  const frames = []
  session.on('Page.screencastFrame', e => {
    session.send('Page.screencastFrameAck', { sessionId: e.sessionId }).catch(() => {})
    frames.push({ time: e.metadata.timestamp, data: e.data })
  })
  await session.send('Page.startScreencast', { format: 'jpeg', quality: 87, everyNthFrame: 1 })
  await p.click('#play')
  for (const n of chart().slice(0, 10)) {
    await p.waitForFunction(at => window.__THREE_GAME_DIAGNOSTICS__.beat >= at, n.at - (mobile ? 0.1 : 0.04), { timeout: 6000 })
    if (mobile) await p.tap(`[data-key="${n.key}"]`)
    else await p.keyboard.press(n.key.toLowerCase())
  }
  await p.waitForTimeout(420)
  await session.send('Page.stopScreencast')
  const result = await p.evaluate(async () => {
    const stop = new Promise(res => recording.onstop = res)
    recording.stop(); await stop
    const reader = new FileReader()
    const data = new Promise(res => reader.onload = () => res(reader.result))
    reader.readAsDataURL(new Blob(audioChunks))
    return { soundStart, base64: (await data).split(',')[1], samples: performanceSamples }
  })
  const { samples, soundStart, base64 } = result
  const elapsed = frames.at(-1).time - frames[0].time
  const summary = {
    frames: frames.length,
    elapsed,
    offset: soundStart / 1000 - frames[0].time,
    combo: samples.at(-1)[2],
    fps: 1000 * (samples.length - 1) / (samples.at(-1)[0] - samples[0][0]),
    peakCalls: Math.max(...samples.map(s => s[3])),
    peakTriangles: Math.max(...samples.map(s => s[4])),
    errors
  }
  console.log(summary)
  writeFileSync(out + '/timing.json', JSON.stringify({ summary, samples }))
  writeFileSync(out + '/original.webm', Buffer.from(base64, 'base64'))
  const list = []
  for (let i = 0; i < frames.length; i++) {
    const name = 'f' + i + '.jpg'
    writeFileSync(out + '/' + name, Buffer.from(frames[i].data, 'base64'))
    list.push('file ' + name, 'duration ' + Math.max(0.001, (frames[i + 1]?.time ?? frames[i].time + 0.032) - frames[i].time))
  }
  writeFileSync(out + '/sequence.txt', list.join('\n'))
  execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-f', 'concat', '-safe', '0', '-i', out + '/sequence.txt', '-itsoffset', String(summary.offset), '-i', out + '/original.webm', '-vf', 'fps=30', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '17', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-movflags', '+faststart', out + '.mp4'])
  if (errors.length || summary.combo < 8) throw Error('Inspect runtime or missed inputs')
} finally {
  await browser.close()
}
