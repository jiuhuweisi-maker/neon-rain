const noiseBuffers = new WeakMap();

function noiseBuffer(ctx) {
  let buffer = noiseBuffers.get(ctx);
  if (!buffer) {
    buffer = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    noiseBuffers.set(ctx, buffer);
  }
  return buffer;
}

function noiseHit(ctx, out, t, duration, level, cutoff) {
  const source = ctx.createBufferSource();
  source.buffer = noiseBuffer(ctx);
  const filter = ctx.createBiquadFilter();
  filter.type = "highpass";
  filter.frequency.setValueAtTime(cutoff, t);
  const gain = ctx.createGain();
  gain.gain.setValueAtTime(level, t);
  gain.gain.exponentialRampToValueAtTime(0.001, t + duration);
  source.connect(filter).connect(gain).connect(out);
  source.onended = () => {
    source.disconnect();
    filter.disconnect();
    gain.disconnect();
  };
  source.start(t);
  source.stop(t + duration);
}

function kick(ctx, out, t, level) {
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = "sine";
  osc.frequency.setValueAtTime(145, t);
  osc.frequency.exponentialRampToValueAtTime(46, t + 0.13);
  gain.gain.setValueAtTime(level, t);
  gain.gain.exponentialRampToValueAtTime(0.001, t + 0.23);
  osc.connect(gain).connect(out);
  osc.onended = () => {
    osc.disconnect();
    gain.disconnect();
  };
  osc.start(t);
  osc.stop(t + 0.24);
}

function snare(ctx, out, t, level) {
  noiseHit(ctx, out, t, 0.105, level, 1500);
  const body = ctx.createOscillator();
  const gain = ctx.createGain();
  body.type = "triangle";
  body.frequency.setValueAtTime(190, t);
  gain.gain.setValueAtTime(level * 0.38, t);
  gain.gain.exponentialRampToValueAtTime(0.001, t + 0.075);
  body.connect(gain).connect(out);
  body.onended = () => {
    body.disconnect();
    gain.disconnect();
  };
  body.start(t);
  body.stop(t + 0.08);
}

export function drum(ctx, out, t, step) {
  if (step < 0 || step > 135) return;
  const pos = step % 16;
  const countIn = step < 8;

  if (countIn) {
    if (step % 2 === 0) noiseHit(ctx, out, t, 0.025, step === 6 ? 0.105 : 0.065, 5200);
    return;
  }

  const build = step >= 40 && step < 88;
  const sprint = step >= 88;
  const phraseEnd = pos >= 14;
  const kickLevel = sprint ? 0.34 : build ? 0.30 : 0.27;
  const snareLevel = sprint ? 0.105 : build ? 0.09 : 0.085;

  if (pos % 2 === 0) kick(ctx, out, t, kickLevel);
  if (build && pos === 11) kick(ctx, out, t, 0.12);
  if (sprint && (pos === 7 || pos === 13)) kick(ctx, out, t, 0.14);

  if (pos % 4 === 2) snare(ctx, out, t, snareLevel);
  if (sprint && phraseEnd && pos === 15) snare(ctx, out, t, 0.045);

  const hatLevel = sprint ? 0.028 : build ? 0.024 : 0.021;
  if (step % 2 === 0) noiseHit(ctx, out, t, 0.022, hatLevel, 6800);
  else if (build && pos % 4 === 3) noiseHit(ctx, out, t, 0.018, 0.009, 7600);
  else if (sprint && pos % 4 === 1) noiseHit(ctx, out, t, 0.018, 0.012, 7600);

  if (phraseEnd && pos === 14 && step < 135) {
    noiseHit(ctx, out, t, 0.045, 0.025, 4300);
  }
  if (step === 135) {
    kick(ctx, out, t, 0.38);
    snare(ctx, out, t, 0.12);
    noiseHit(ctx, out, t, 0.07, 0.035, 5000);
  }
}
