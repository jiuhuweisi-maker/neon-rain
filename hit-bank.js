// Short one-shots synthesized once at the device sample rate. No oscillator
// graph construction on a hit, no look-ahead compression on the song.
export function createHitBank(ctx, destination) {
  const bus = ctx.createWaveShaper()
  bus.curve = Float32Array.from({length:4097}, (_,i) => .46 * Math.tanh((i / 2048 - 1) / .46))
  bus.connect(destination)
  const buffers = new Map()
  let seed = 28717
  function bake(name, duration, layers) {
    const buffer = ctx.createBuffer(1, Math.ceil(ctx.sampleRate * duration), ctx.sampleRate)
    const data = buffer.getChannelData(0)
    for (const [type, from, to, length, amp, attack=.001, delay=0] of layers) {
      let phase=0, low=0, high=0
      const count=Math.floor(length*ctx.sampleRate), offset=Math.round(delay*ctx.sampleRate)
      for (let i=0;i<count;i++) {
        const t=i/count, hz=from*(to/from)**t
        const step=Math.PI*2*hz/ctx.sampleRate
        phase+=step
        let value=Math.sin(phase)
        if (type==='air') {
          seed=(Math.imul(seed,1664525)+1013904223)>>>0
          const white=seed/2147483648-1
          low+=(white-low)*(1-Math.exp(-step*1.65))
          high+=(white-high)*(1-Math.exp(-step*.55))
          value=low-high
        }
        const env=Math.min(1,i/(attack*ctx.sampleRate))*Math.exp(-3.6*t)*(1-t*t)
        data[offset+i]+=value*env*amp
      }
    }
    buffers.set(name,buffer)
  }
  for (const [grade,factor,gain] of [['PERFECT',1,1],['GREAT',.71,.82],['GOOD',.33,.64]]) {
    bake(grade,.12,[
      ['air',6800*factor,2300*factor,.037,.27*gain,.00065],
      ['ring',3250*factor,2840*factor,.066,.12*gain],
      ['ring',5220*factor,4910*factor,.046,.058*gain,.001,.002],
      ['body',212,78,.105,.165*gain,.002]
    ])
  }
  bake('accent',.15,[['body',163,59,.14,.16,.003],['air',2800,900,.068,.16,.002]])
  // Crisp, bright upward dual-harmonic metallic swipe for unmistakable Flick feedback.
  bake('flick',.17,[
    ['air',5600,11800,.046,.39,.00065,0],
    ['ring',4200,7200,.034,.32,.0005,0],
    ['ring',1980,4400,.118,.34,.0018,.005],
    ['ring',2970,6600,.096,.24,.0018,.011],
    ['ring',5940,8800,.072,.14,.002,.016]
  ])
  bake('pulse',.105,[['body',360,332,.098,.032,.013],['ring',1260,1340,.082,.016,.011]])
  bake('release',.13,[['ring',1800,2240,.118,.072,.004],['air',3500,1500,.07,.13,.004]])
  bake('miss',.16,[['body',135,53,.15,.17,.004],['air',630,145,.082,.17,.002]])
  bake('key',.045,[['air',4300,2700,.035,.115],['body',870,540,.032,.058]])
  let variant=0
  // Keep the attack and accent in tune with one another on the same tap.
  function play(id, lane=1, level=1, rate) {
    const voice=ctx.createBufferSource()
    voice.buffer=buffers.get(id)
    voice.playbackRate.value=rate ?? (1+(lane-1.5)*.036+((variant++%3)-1)*.012)
    if (level===1) voice.connect(bus)
    else {
      const gain=ctx.createGain()
      gain.gain.value=level
      voice.connect(gain).connect(bus)
    }
    voice.start()
  }
  return {play, hit(n,grade) {
    const chord=n.chordCount===2
    const level=grade==='PERFECT'?1:grade==='GREAT'?.76:.52
    if (n.type==='flick') {
      play('flick',n.lane,level)
      play(grade,n.lane,.52)
      return
    }
    const rate = n.type==='tap' ? .95+Math.random()*.1 : undefined
    play(grade,n.lane,chord?.72:1,rate)
    if (chord || n.type==='hold' || n.type==='slide' || n.at%4===0)
      play('accent',n.lane,level*(chord?.62:.82),rate)
  }}
}
