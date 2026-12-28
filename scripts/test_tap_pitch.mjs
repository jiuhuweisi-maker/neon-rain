import assert from 'node:assert/strict'
import {createHitBank} from '../hit-bank.js'
const rates=[]
const node=()=>({connect:dest=>dest,gain:{},playbackRate:{},start(){rates.push(this.playbackRate.value)}})
const bank=createHitBank({sampleRate:48000,createWaveShaper:node,createGain:node,
  createBuffer:(channels,length)=>({getChannelData:()=>new Float32Array(length)}),
  createBufferSource:node},node())
const random=Math.random
try {
  for(const value of [0,.25,.5,.75,.999999]){
    Math.random=()=>value
    for(let lane=0;lane<4;lane++){
      bank.hit({type:'tap',lane,at:4},'PERFECT')
      assert.equal(rates.at(-1),rates.at(-2))
      assert.ok(Math.abs(rates.at(-1)-(.95+.1*value))<1e-6)
    }
  }
} finally { Math.random=random }
console.log('TAP_PITCH_OK',Math.min(...rates),Math.max(...rates))
