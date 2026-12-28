import { catalog } from './song-catalog.js'
import { audioBus, setMix } from './audio.js'
import { KEYS, aizoClock, getSettings } from './score.js'

if (!import.meta.env.DEV) throw Error('仅供开发环境使用')

const $ = s => document.querySelector(s)
const song = $('#song'), modes = $('#modes'), toggle = $('#toggle')
const status = $('#status'), download = $('#download'), progress = $('progress')
const pads = [...document.querySelectorAll('kbd')]
const entries = catalog.filter(e => e.directory)
for(const entry of entries){
  const button=document.createElement('button')
  button.textContent=entry.title
  button.dataset.song=entry.id
  button.onclick=()=>{
    song.dataset.current=entry.id
    for(const b of song.querySelectorAll('button'))b.setAttribute('aria-pressed',String(b===button))
  }
  song.append(button)
}
song.querySelector('button').click()
const mode = () => $('input:checked').value
function hint() {
  $('#hint').textContent = mode()==='rhythm'
    ? '任选 D / F / J / K 敲节奏，不分轨。仅播放原曲。'
    : 'D / F / J / K 对应四条轨道。双押分别记录，保留原始时间。'
}
modes.onchange = hint
hint()
toggle.disabled = !entries.length
status.textContent = '原始时间 · 不量化 · 仅保存在本机'

let take, clock, timer
const held = new Map()
function display(sec) {
  const ms = Math.floor(sec*1000)
  const pad = n => String(n).padStart(2,'0')
  $('#time').textContent = pad(Math.floor(ms/60000))+':'+pad(Math.floor(ms/1000)%60)+'.'+String(ms%1000).padStart(3,'0')
  progress.value = sec
  $('#count').textContent = take.events.length+' 次'
}
function releaseAll() {
  held.clear()
  pads.forEach(p => p.classList.remove('on'))
}
function finish(reason) {
  if (!clock) return
  clearInterval(timer)
  const end = Math.min(clock.elapsedSec(),clock.durationSec)
  take.endMs = end*1000
  take.reason = reason
  take.sync = clock.sync()
  clock.stop()
  clock = null
  releaseAll()
  display(end)
  song.disabled = modes.disabled = false
  toggle.classList.remove('live')
  toggle.textContent = '再录一次'
  status.textContent = '已结束 · '+take.events.length+' 次按键'
  if (download.href) URL.revokeObjectURL(download.href)
  download.href = URL.createObjectURL(new Blob([JSON.stringify(take,null,2)],{type:'application/json'}))
  download.download = take.songId+'-'+take.mode+'-'+Date.now()+'.json'
  download.hidden = false
  download.click()
}
async function load(url) {
  const response = await fetch(url)
  if (!response.ok) throw Error('加载失败 '+response.status)
  return response
}
toggle.onclick = async () => {
  if (clock) return finish('stop')
  const entry = entries.find(e=>e.id===song.dataset.current)
  song.disabled = modes.disabled = toggle.disabled = true
  progress.value = 0
  $('#time').textContent = '00:00.000'
  $('#count').textContent = '0 次'
  toggle.textContent = '正在载入…'
  status.textContent = '等待音乐开始后再敲键'
  try {
    const {context} = audioBus()
    await context.resume()
    const meta = await (await load(entry.directory+'manifest.json')).json()
    const buffer = await context.decodeAudioData(await (await load(meta.audioUrl)).arrayBuffer())
    const bgm = getSettings().bgm
    if (bgm === 0) throw Error('请先在游戏设置中调高背景音乐音量')
    setMix({bgm,sfx:0})
    clock = aizoClock(buffer,meta,'short',0)
    take = {version:1,songId:entry.id,title:entry.title,audioUrl:meta.audioUrl,
      mode:mode(),timeBase:'audible song start (ms)',durationMs:clock.durationSec*1000,
      bpm:meta.bpm,firstBeatSec:meta.firstBeatSec,events:[]}
    progress.max = clock.durationSec
    display(0)
    toggle.blur()
    toggle.classList.add('live')
    toggle.textContent = '停止并导出 JSON'
    status.textContent = '● 录制中 · 播放结束自动下载'
    timer = setInterval(()=>{
      if (clock.isEnded()) finish('ended')
      else display(clock.elapsedSec())
    },30)
  } catch (err) {
    clock?.stop()
    clock = null
    song.disabled = modes.disabled = false
    toggle.textContent = '播放并录制'
    status.textContent = '无法开始录制 · '+err.message
  } finally { toggle.disabled = false }
}
function record(e) {
  if (!clock || !e.code.startsWith('Key')) return
  const key = e.code.slice(3)
  const lane = KEYS.indexOf(key)
  if (lane<0 || e.ctrlKey || e.metaKey || e.altKey) return
  e.preventDefault()
  if (e.repeat) return
  const sec = clock.eventSeconds(e.timeStamp)
  if (e.type==='keyup') {
    const event = held.get(key)
    if (event) event.upMs = sec*1000
    held.delete(key)
    pads[lane].classList.remove('on')
    return
  }
  if (held.has(key) || sec<=0 || sec>=clock.durationSec) return
  const event = {timeMs:sec*1000,key}
  if (take.mode==='lanes') event.lane = lane
  take.events.push(event)
  held.set(key,event)
  pads[lane].classList.add('on')
}
addEventListener('keydown',record)
addEventListener('keyup',record)
addEventListener('blur',releaseAll)
addEventListener('beforeunload',e=>{
  if (clock) { e.preventDefault(); e.returnValue = true }
})
