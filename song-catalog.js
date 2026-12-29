import ready from './catalog-ready.json' with {type:'json'}
import { loadPack, assetUrl } from './score.js'
import { audioBus } from './audio.js'

// A directory is assigned only after mastering and validating both charts.
// Each directory has manifest.json, its two chart files and a local audioUrl.
const common = 'Common_Cause_Failure'
export const catalog = [
  {id:'aizo', title:'AIZO', directory:'audio/charts/'},
  {id:'520am', title:'520AM', author:'xaio123hu'},
  {id:'jiugui', title:'酒鬼女神的酒诡', author:'死颅A'},
  {id:'that-girl', title:'That Girl', author:'星辰梦奈酱Neko'},
  {id:'ruguokeyi', title:'如果可以', author:'葬原雪莲'},
  {id:'yuai', title:'雨爱', author:'梓月-ZiYue'},
  {id:'all-my-people', title:'All My People', author:common},
  {id:'dongnan', title:'东南苦行山', author:common},
  {id:'xinsi', title:'心似烟火', author:common},
  {id:'pengyou', title:'朋友的酒', author:common},
  {id:'light-dance', title:'ライトダンス (Light Dance)', author:'skeleton7382', filename:'light-dance.mp3'}
]

for (const entry of catalog) {
  if (entry.id!=="aizo" && ready.includes(entry.id)) entry.directory="audio/songs/"+entry.id+"/"
}

// Keep at most 2 decoded non-AIZO songs in LRU cache and reuse the shared
// AudioContext instead of spawning a new OfflineAudioContext on every switch.
const decodedCache = new Map()
const MAX_CACHED_SONGS = 2

export async function openSong(entry) {
  if (!entry?.directory) throw Error('曲目未就绪')
  if (entry.id === 'aizo') return undefined // Restore the resident default pack.
  if (decodedCache.has(entry.id)) {
    const hit = decodedCache.get(entry.id)
    decodedCache.delete(entry.id)
    decodedCache.set(entry.id, hit)
    return hit
  }
  const pack = await loadPack(entry.directory)
  const {audioUrl, shortEndSec} = pack.meta
  if (!String(audioUrl || '').replace(/^\/+/, '').startsWith(entry.directory.replace(/^\/+/, '')) || !(shortEndSec > 60))
    throw Error('曲目清单不完整')
  const audio = await fetch(assetUrl(audioUrl))
  if (!audio.ok) throw Error('曲目音频不可用')
  const bytes = await audio.arrayBuffer()
  const { context } = audioBus()
  const buffer = context
    ? await context.decodeAudioData(bytes)
    : await new OfflineAudioContext(2,1,44100).decodeAudioData(bytes)
  if (Math.abs(buffer.duration-shortEndSec)>.15) throw Error('短版时长不匹配')
  const result = {...pack, buffer, id:'song_'+entry.id, entry}
  decodedCache.set(entry.id, result)
  while (decodedCache.size > MAX_CACHED_SONGS) {
    decodedCache.delete(decodedCache.keys().next().value)
  }
  return result
}
