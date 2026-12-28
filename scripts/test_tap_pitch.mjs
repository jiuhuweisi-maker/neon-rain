import assert from 'node:assert/strict'
import {createHitBank} from '../hit-bank.js'
const rates=[]
const node=()=>({connect:dest=>dest,gain:{},playbackRate:{},start(){rates.push(this.playbackRate.value)}})
const bank=createHitBank({sampleRate:48000,createWaveShaper:node,createGain:node,
  createBuffer:(channels,length)=>({getChannelData:()=>new Float32Array(length)}),
  createBufferSource:node},node())
for (const type of ['tap','hold','slide','flick']) {
  for (const at of [1,4,4.25,8]) for (let lane=0;lane<4;lane++) {
    for (const chordCount of [1,2]) {
      const before=rates.length
      bank.hit({type,lane,at,chordCount},'PERFECT')
      assert.equal(rates.length,before+1)
      assert.equal(rates.at(-1),1)
    }
  }
}
console.log('TAP_PITCH_OK',rates.length)
