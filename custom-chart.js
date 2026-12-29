import { validateNotes } from './score.js'

export async function prepareSong(file) {
  if (!file.size || file.size > 48*1024*1024) throw Error('请选择 48 MB 以内的非空音频')
  if (!globalThis.crypto?.subtle) throw Error('本地分析请使用 HTTPS 或 localhost')
  const bytes = await file.arrayBuffer()
  const digest = await crypto.subtle.digest('SHA-256', bytes)
  const id = Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2,'0')).join('')
  let buffer
  try {
    buffer = await new OfflineAudioContext(2,1,44100).decodeAudioData(bytes)
  } catch {
    throw Error('无法解码，请换用 WAV 或 MP3')
  }
  if (buffer.duration < 8 || buffer.duration > 600) throw Error('请选择 8 秒至 10 分钟的音频')
  const offline = new OfflineAudioContext(1,Math.ceil(buffer.duration*22050),22050)
  const source = offline.createBufferSource()
  source.buffer = buffer
  source.connect(offline.destination)
  source.start()
  const pcm = (await offline.startRendering()).getChannelData(0)
  const worker = new Worker(new URL('./chart-worker.js',import.meta.url), {type:'module'})
  let timeout
  try {
    const pack = await new Promise((resolve,reject) => {
      worker.onmessage = ({data}) => data.error ? reject(Error(data.error)) : resolve(data)
      timeout = setTimeout(()=>reject(Error('分析超时，请缩短歌曲后重试')),120000)
      worker.onmessageerror = () => reject(Error('无法读取谱面，请重试'))
      worker.onerror = () => reject(Error('分析失败，请重试'))
      worker.postMessage(pcm,[pcm.buffer])
    })
    for (const [diff,chart] of Object.entries(pack.charts)) {
      const peak = validateNotes(chart.short,pack.meta.beatSec)
      if (diff === 'simple' && peak > 1) throw Error('简单谱面重叠')
    }
    pack.meta.custom = true
    pack.meta.title = file.name
    return {...pack,buffer,id}
  } finally {
    clearTimeout(timeout)
    worker.terminate()
  }
}
