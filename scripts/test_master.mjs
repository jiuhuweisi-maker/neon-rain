import assert from 'node:assert/strict'
import { mkdtempSync, writeFileSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { scan, master, decode } from '../tools/local-audio.mjs'
import { noiseClicks } from './test_clicks.mjs'
const root=mkdtempSync(join(tmpdir(),'nr-master-'))
const file=join(root,'source.wav'),out=join(root,'test.mp3')
const wav=noiseClicks(72)
writeFileSync(file,wav)
const report=scan(file)
console.log(root,report)
assert.ok(Math.abs(report.candidate.bpm-120)<1)
assert.ok(report.candidate.beatSupport>.9)
const result=master(file,out,65,.5)
console.log(result)
assert.ok(Math.abs(decode(out).durationSec-65)<.02)
assert.deepEqual(readFileSync(file),wav)
console.log('MASTER_OK')
