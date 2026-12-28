export function clicks(seconds=20) {
  const rate = 22050, bytes = rate*seconds*2
  const wav = Buffer.alloc(44+bytes)
  wav.write('RIFF')
  wav.writeUInt32LE(bytes+36,4)
  wav.write('WAVEfmt ',8)
  wav.writeUInt32LE(16,16)
  wav.writeUInt16LE(1,20)
  wav.writeUInt16LE(1,22)
  wav.writeUInt32LE(rate,24)
  wav.writeUInt32LE(rate*2,28)
  wav.writeUInt16LE(2,32)
  wav.writeUInt16LE(16,34)
  wav.write('data',36)
  wav.writeUInt32LE(bytes,40)
  for (let i=44;i<wav.length;i+=rate) wav.writeInt16LE(30000,i)
  return wav
}

// Non-tonal noise pulses with enough duty cycle for gated loudness tests.
export function noiseClicks(seconds=72){
  const wav=clicks(seconds)
  let seed=27
  for(let start=44;start<wav.length;start+=22050) {
    for(let i=0;i<6000;i++){
      if (i%3===0) seed=(Math.imul(seed,1664525)+1013904223)>>>0
      const level=start>=44+65*44100 ? .15 : 1
      wav.writeInt16LE(Math.round((seed/2**32-.5)*24000*level*(1-i/6000)**.35),start+i*2)
    }
  }
  return wav
}
