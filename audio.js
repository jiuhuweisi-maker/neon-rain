import { createHitBank } from './hit-bank.js'
let hits, music, effects
export const defaultMix = { bgm: 76, sfx: 64 }
let musicLevel = defaultMix.bgm / 100, effectsLevel = defaultMix.sfx / 100
export function setMix({bgm,sfx}) {
  musicLevel = bgm / 100
  effectsLevel = sfx / 100
  if (!music) return
  ramp(music.gain, musicLevel, context.currentTime)
  ramp(effects.gain, effectsLevel, context.currentTime)
}
let context;
let master;
let noiseBuffer;
let rain;
let muted = false;
let started = false;
let heyBuffer = null, heyPromise = null;
let auditionNode = null, auditionGain = null, auditionId = null, auditionWanted = false, auditionBuf = null, auditionAnalyser = null, auditionBins = null;

function setup() {
  if (context) return;
  const Audio = window.AudioContext || window.webkitAudioContext;
  if (!Audio) return;
  context = new Audio({latencyHint:"interactive"});
  master = context.createGain();
  master.gain.value = muted ? 0 : 0.8;
  // Unity through the normal mix, smooth protection for coincident peaks.
  const ceiling = context.createWaveShaper()
  ceiling.curve = Float32Array.from({length:4097}, (_,i) => {
    const x=i/2048-1
    return Math.abs(x)<=.82 ? x : Math.sign(x)*(.82+.14*Math.tanh((Math.abs(x)-.82)/.14))
  })
  master.connect(ceiling).connect(context.destination)
  music = context.createGain()
  effects = context.createGain()
  music.gain.value = musicLevel
  effects.gain.value = effectsLevel
  music.connect(master)
  effects.connect(master)
  hits = createHitBank(context,effects)
  noiseBuffer = context.createBuffer(1, context.sampleRate * 2, context.sampleRate);
  const data = noiseBuffer.getChannelData(0);
  for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
}

function resumeIfNeeded() {
  if (!muted && context && context.state === "suspended") {
    context.resume().catch(() => {});
  }
}

function ramp(param, value, time, duration = 0.04) {
  param.cancelScheduledValues(time);
  param.setValueAtTime(param.value, time);
  param.linearRampToValueAtTime(value, time + duration);
}

function noise(filterType, from, to, duration, volume, at) {
  const source = context.createBufferSource();
  const filter = context.createBiquadFilter();
  const gain = context.createGain();
  source.buffer = noiseBuffer;
  source.loop = true;
  filter.type = filterType;
  filter.frequency.setValueAtTime(from, at);
  filter.frequency.exponentialRampToValueAtTime(to, at + duration);
  gain.gain.setValueAtTime(volume, at);
  gain.gain.exponentialRampToValueAtTime(0.001, at + duration);
  source.connect(filter).connect(gain).connect(master);
  source.start(at);
  source.stop(at + duration);
}

function tone(frequency, endFrequency, duration, volume, wave = "sine", delay = 0) {
  const at = context.currentTime + delay;
  const oscillator = context.createOscillator();
  const gain = context.createGain();
  oscillator.type = wave;
  oscillator.frequency.setValueAtTime(frequency, at);
  oscillator.frequency.exponentialRampToValueAtTime(endFrequency, at + duration);
  gain.gain.setValueAtTime(volume, at);
  gain.gain.exponentialRampToValueAtTime(0.001, at + duration);
  oscillator.connect(gain).connect(master);
  oscillator.start(at);
  oscillator.stop(at + duration);
}

export function sound(id) {
  if (!["start", "mute", "unmute", "slash", "parry", "damage", "cue", "miss"].includes(id)) return;
  setup();
  if (!context) return;
  if (id === "mute" || id === "unmute") {
    muted = id === "mute";
    ramp(master.gain, muted ? 0 : 0.8, context.currentTime);
    resumeIfNeeded();
    return;
  }
  resumeIfNeeded();
  if (id === "start") {
    if (started) return;
    started = true;
    const source = context.createBufferSource();
    const low = context.createBiquadFilter();
    const high = context.createBiquadFilter();
    rain = context.createGain();
    source.buffer = noiseBuffer;
    source.loop = true;
    low.type = "lowpass";
    low.frequency.value = 1400;
    high.type = "highpass";
    high.frequency.value = 220;
    // The room bed used to be louder than the hit bank in a dense phrase.
    rain.gain.value = .024;
    source.connect(low).connect(high).connect(rain).connect(master);
    source.start();
    return;
  }
  if (id === "slash") {
    const at = context.currentTime;
    noise("bandpass", 2600, 300, 0.32, 0.34, at);
    tone(1800, 500, 0.16, 0.08, "triangle");
  } else if (id === "parry") {
    const at = context.currentTime;
    noise("highpass", 4200, 700, 0.09, 0.28, at);
    tone(1450, 1380, 0.8, 0.24);
    tone(2190, 2100, 0.62, 0.12);
  } else if (id === "damage") {
    const at = context.currentTime;
    noise("lowpass", 700, 90, 0.28, 0.38, at);
    tone(125, 48, 0.38, 0.3, "triangle");
  } else if (id === "cue") {
    tone(1980, 2320, 0.11, 0.075, "sine");
  } else if (id === "miss") {
    tone(220, 140, 0.09, 0.09, "triangle");
  }
}

const KEY_SOUND_STORAGE = "neon_rain_keysound";
const SFX_MODE_STORAGE = "neon_rain_sfx_mode_v1";
export function defaultSfxMode() {
  try {
    if (typeof matchMedia === "function" && matchMedia("(pointer: coarse)").matches) return "locked";
  } catch {}
  return "live";
}
let sfxMode = defaultSfxMode();
let lastActiveSfxMode = sfxMode;
let keySoundOn = true;
try {
  const savedMode = localStorage.getItem(SFX_MODE_STORAGE);
  if (savedMode === "locked" || savedMode === "live" || savedMode === "off") {
    sfxMode = savedMode;
    if (savedMode !== "off") lastActiveSfxMode = savedMode;
    keySoundOn = savedMode !== "off";
  } else {
    const saved = localStorage.getItem(KEY_SOUND_STORAGE);
    if (saved === "0") {
      keySoundOn = false;
      sfxMode = "off";
    }
  }
} catch {}

export function getSfxMode() { return sfxMode; }
export function setSfxMode(mode) {
  const next = mode === "locked" || mode === "live" || mode === "off" ? mode : defaultSfxMode();
  sfxMode = next;
  if (next !== "off") lastActiveSfxMode = next;
  keySoundOn = next !== "off";
  try {
    localStorage.setItem(SFX_MODE_STORAGE, next);
    localStorage.setItem(KEY_SOUND_STORAGE, keySoundOn ? "1" : "0");
  } catch {}
  return sfxMode;
}
export function isKeySoundEnabled() { return keySoundOn; }
export function setKeySoundEnabled(on) {
  setSfxMode(on ? (lastActiveSfxMode || defaultSfxMode()) : "off");
  return keySoundOn;
}
export function resetHitDedupe() { hits?.resetDedupe?.(); }

let lastHapticAt = 0;
export function haptic(kind = "tap") {
  try {
    if (typeof navigator === "undefined" || typeof navigator.vibrate !== "function") return;
    const now = performance.now();
    if (now - lastHapticAt < 28) return;
    lastHapticAt = now;
    navigator.vibrate(kind === "heavy" ? 12 : 7);
  } catch {}
}

export function audioBus() { setup(); return { context, master, music, effects }; }

// Audition & watch explicitly play the hit track on hardware audio time
// without allocating a giant whole-song buffer or altering gameplay preferences.
export function scheduleHitTrack(meta, notes, startCtxTime, fromSec = 0, duration = Infinity, initialGate = true) {
  setup()
  return hits.scheduleTrack(meta, notes, startCtxTime, fromSec, duration, initialGate)
}

export function previewChart(buffer, meta, notes, ended, preparation = 0) {
  setup()
  return hits.preview(buffer, meta, notes, music, ended, preparation)
}

// Seamless crossfade audition engine for home & song-select (replaces fixed AIZO-only & manual button)
function ensureAuditionAnalyser() {
  if (auditionAnalyser || !context) return auditionAnalyser
  auditionAnalyser = context.createAnalyser()
  auditionAnalyser.fftSize = 64
  auditionAnalyser.smoothingTimeConstant = 0.78
  auditionAnalyser.connect(music)
  auditionBins = new Uint8Array(auditionAnalyser.frequencyBinCount)
  return auditionAnalyser
}

function fadeOutNode(src, g, fadeSec = 0.30) {
  if (!src || !g || !context) return
  const now = context.currentTime
  try {
    g.gain.cancelScheduledValues(now)
    g.gain.setValueAtTime(Math.max(0.0001, g.gain.value), now)
    g.gain.linearRampToValueAtTime(0.0001, now + fadeSec)
    src.stop(now + fadeSec + 0.03)
  } catch {}
}

function _launchAudition(fadeSec = 0.36) {
  if (!auditionWanted || !auditionBuf || !context || !music) return
  if (auditionNode) return
  if (context.state === 'suspended') {
    context.resume().then(() => {
      if (auditionWanted && !auditionNode && context.state === 'running') _launchAudition(fadeSec)
    }).catch(() => {})
    if (context.state !== 'running') return
  }
  const analyser = ensureAuditionAnalyser()
  const src = context.createBufferSource()
  const g = context.createGain()
  const now = context.currentTime
  src.buffer = auditionBuf
  src.loop = true
  g.gain.setValueAtTime(0.0001, now)
  g.gain.linearRampToValueAtTime(0.82, now + fadeSec)
  src.connect(g).connect(analyser || music)
  src.onended = () => {
    if (auditionNode === src) { auditionNode = null; auditionGain = null }
  }
  auditionNode = src
  auditionGain = g
  src.start(now, 0)
}

export function startTrackAudition(buffer, { id = 'aizo', fadeSec = 0.36 } = {}) {
  setup()
  if (!buffer) return
  if (auditionWanted && auditionId === id && auditionBuf === buffer && auditionNode) return
  const prevSrc = auditionNode, prevGain = auditionGain
  auditionNode = null; auditionGain = null
  if (prevSrc && prevGain) fadeOutNode(prevSrc, prevGain, Math.min(0.32, fadeSec))
  auditionBuf = buffer
  auditionId = id
  auditionWanted = true
  _launchAudition(fadeSec)
}

export function unlockAudition() {
  if (!auditionWanted || !auditionBuf) return
  setup()
  if (!context) return
  if (context.state === 'suspended') {
    context.resume().then(() => _launchAudition(0.32)).catch(() => {})
  } else {
    _launchAudition(0.32)
  }
}

export function stopTrackAudition(fadeSec = 0.22) {
  auditionWanted = false
  if (!auditionNode || !context) return
  const src = auditionNode, g = auditionGain
  auditionNode = null; auditionGain = null
  fadeOutNode(src, g, fadeSec)
}

export function isAuditionPlaying() {
  return !!(auditionWanted && auditionNode && context && context.state === 'running' && !muted && musicLevel > 0.001)
}

// Fill 4-bar normalized audio energy [0..1] for the active song card waveform (zero GC)
export function getAuditionWave(out4) {
  if (!isAuditionPlaying() || !auditionAnalyser || !auditionBins) {
    out4[0] = out4[1] = out4[2] = out4[3] = 0
    return false
  }
  auditionAnalyser.getByteFrequencyData(auditionBins)
  // 4 musically balanced frequency bands across 32 bins
  const b0 = (auditionBins[1] + auditionBins[2] + auditionBins[3]) / (3 * 255)
  const b1 = (auditionBins[4] + auditionBins[5] + auditionBins[6] + auditionBins[7]) / (4 * 255)
  const b2 = (auditionBins[8] + auditionBins[10] + auditionBins[12]) / (3 * 255)
  const b3 = (auditionBins[14] + auditionBins[17] + auditionBins[20]) / (3 * 255)
  out4[0] = Math.min(1, b0 * 1.15)
  out4[1] = Math.min(1, b1 * 1.25)
  out4[2] = Math.min(1, b2 * 1.38)
  out4[3] = Math.min(1, b3 * 1.55)
  return true
}

// Backwards-compatible aliases
export const startMenuBgm = (buf, id = 'aizo') => startTrackAudition(buf, { id })
export const unlockMenuBgm = unlockAudition
export const stopMenuBgm = stopTrackAudition

// Preload & play the opening "hey?" voice clip (/audio/hey.mp3)
export async function preloadHeyVoice() {
  if (heyBuffer) return heyBuffer
  if (heyPromise) return heyPromise
  setup()
  if (!context) return null
  heyPromise = fetch((import.meta.env.BASE_URL || './') + 'audio/hey.mp3')
    .then(r => { if (!r.ok) throw Error('hey.mp3 missing'); return r.arrayBuffer() })
    .then(ab => context.decodeAudioData(ab))
    .then(buf => { heyBuffer = buf; return buf })
    .catch(() => null)
  return heyPromise
}

export function playHeyVoice() {
  if (muted) return
  setup()
  if (!context) return
  resumeIfNeeded()
  const fire = buf => {
    if (!buf || muted || !context || !master) return
    try {
      const src = context.createBufferSource()
      const g = context.createGain()
      src.buffer = buf
      g.gain.value = 0.95
      src.connect(g).connect(master)
      src.start(context.currentTime + 0.01)
    } catch {}
  }
  if (heyBuffer) fire(heyBuffer)
  else preloadHeyVoice().then(fire)
}

// Short high-precision metronome click for audio latency calibration wizard
export function calibrationClick(atCtxTime, accent = false) {
  setup()
  if (!context) return
  resumeIfNeeded()
  const osc = context.createOscillator()
  const g = context.createGain()
  osc.type = 'triangle'
  const freq = accent ? 1480 : 988
  osc.frequency.setValueAtTime(freq, atCtxTime)
  osc.frequency.exponentialRampToValueAtTime(freq * 0.72, atCtxTime + 0.045)
  g.gain.setValueAtTime(0.001, atCtxTime)
  g.gain.linearRampToValueAtTime(accent ? 0.34 : 0.24, atCtxTime + 0.003)
  g.gain.exponentialRampToValueAtTime(0.001, atCtxTime + 0.05)
  osc.connect(g).connect(master)
  osc.start(atCtxTime)
  osc.stop(atCtxTime + 0.055)
}

export function strike(note,grade) {
  if (!muted && keySoundOn) hits?.hit(note,grade)
}
export function hitDetail(id,lane) {
  if (!muted && keySoundOn) hits?.play(id,lane)
}
export const keyClick = lane => hitDetail('key',lane)
export const feedbackSound = type => hitDetail(type==='early'?'key':'miss',1)

// 暂停恢复 3-2-1 倒数短促提示音
export function countdownBeep(step = 3) {
  if (muted) return;
  setup();
  if (!context) return;
  resumeIfNeeded();
  const freq = step <= 0 ? 1174.66 : step === 1 ? 880 : 659.25;
  tone(freq, freq * 1.02, step <= 0 ? 0.18 : 0.11, 0.14, "sine");
}

