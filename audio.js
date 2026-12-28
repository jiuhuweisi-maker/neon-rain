import { createHitBank } from './hit-bank.js'
let hits, music, effects
export const defaultMix = { bgm: 60, sfx: 74 }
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
let keySoundOn = true;
try {
  const saved = localStorage.getItem(KEY_SOUND_STORAGE);
  if (saved === "0") keySoundOn = false;
} catch {}

export function isKeySoundEnabled() { return keySoundOn; }
export function setKeySoundEnabled(on) {
  keySoundOn = !!on;
  try { localStorage.setItem(KEY_SOUND_STORAGE, keySoundOn ? "1" : "0"); } catch {}
  return keySoundOn;
}

export function audioBus() { setup(); return { context, master, music, effects }; }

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

