// Local, mono analysis. Frame times refer to window centres, never window ends.
const fps = 100
const quantile = (a,p)=>a.slice().sort((x,y)=>x-y)[Math.floor((a.length-1)*p)] || 1e-6

// Hann STFT, radix-2. Reuse scratch space; retain only band features per frame.
function spectrum(pcm, rate) {
  const N=1024, re=new Float32Array(N), im=new Float32Array(N)
  const win=re.map((_,i)=>.5-.5*Math.cos(2*Math.PI*i/N))
  const cos=re.map((_,i)=>Math.cos(2*Math.PI*i/N))
  const sin=re.map((_,i)=>-Math.sin(2*Math.PI*i/N))
  const rev=new Uint16Array(N)
  for(let i=1;i<N;i++) rev[i]=(rev[i>>1]>>1)|((i&1)<<9)
  const mag=new Float32Array(N/2)
  return centre=>{
    for(let i=0;i<N;i++) re[rev[i]]=(pcm[centre+i-N/2]||0)*win[i]
    im.fill(0)
    for(let h=1;h<N;h*=2){
      for(let i=0;i<N;i+=2*h){
        for(let j=i,k=0;j<i+h;j++,k+=N/(2*h)){
          const a=j+h, x=re[a]*cos[k]-im[a]*sin[k], y=re[a]*sin[k]+im[a]*cos[k]
          re[a]=re[j]-x; im[a]=im[j]-y
          re[j]+=x; im[j]+=y
        }
      }
    }
    for(let i=1;i<mag.length;i++) mag[i]=Math.log1p(2*Math.sqrt(re[i]*re[i]+im[i]*im[i]))
    return mag
  }
}

export function evidence(pcm,rate){
  const size=Math.ceil(pcm.length*fps/rate)
  const vector=()=>new Float32Array(size)
  const low=vector(), air=vector(), body=vector(), tone=vector(), pitch=vector(), flux=vector()
  // Eight register bands, each with energy, attack and harmonic contrast.
  const bands=Array.from({length:24},vector)
  const register=Array.from({length:512},(_,k)=>Math.min(7,Math.max(0,Math.floor(Math.log2(k*rate/1024/55)))))
  const fft=spectrum(pcm,rate), prev=new Float32Array(512), smooth=prev.slice()
  const bin=hz=>Math.round(hz*1024/rate)
  const bass=bin(160), mid=bin(3200), top=Math.min(510,bin(9400))
  for(let i=0;i<size;i++){
    const x=fft(Math.round(i*rate/fps))
    let peak=0
    for(let k=2;k<=top;k++){
      const rise=Math.max(0,x[k]-prev[k])
      flux[i]+=rise
      const band=3*register[k]
      bands[band][i]+=x[k]
      bands[band+1][i]+=rise
      bands[band+2][i]+=Math.max(0,x[k]-(x[k-2]+x[k+2])*.5)
      if(k<=bass) low[i]+=rise
      else if(k>mid) air[i]+=rise
      else {
        // Narrow, persistent ridges favour a sung or instrumental melody.
        // A wide transient raises neighbouring bins together.
        const ridge=Math.max(0,x[k]-(x[k-2]+x[k+2])*.5)
        const stable=Math.min(ridge,smooth[k])
        tone[i]+=stable
        body[i]+=Math.max(0,ridge-smooth[k])
        smooth[k]+=.23*(ridge-smooth[k])
        if(k<bin(950) && stable>peak){peak=stable; pitch[i]=k}
      }
      prev[k]=x[k]
    }
  }
  for(const a of [flux,low,air,body,tone,...bands]){
    const scale=Math.max(quantile(a,.92),Math.max(...a.subarray(0,1000))*.015,1e-5)
    for(let i=0;i<size;i++) a[i]=Math.min(4,a[i]/scale)
  }
  const drum=vector(),voice=vector(),pulse=vector()
  for(let i=0;i<size;i++){
    drum[i]=.52*low[i]+.3*air[i]+.18*flux[i]
    voice[i]=body[i]*Math.min(1,tone[Math.min(size-1,i+5)]*1.45)
      +.85*Math.max(0,tone[Math.min(size-1,i+4)]-tone[Math.max(0,i-3)])
    pulse[i]=Math.min(2.5,.62*drum[i]+.38*flux[i])
  }
  return {flux,drum,voice,pulse,tone,pitch,bands}
}

// Score several beat multiples to avoid locking onto hats or a single subdivision.
export function track(pulse){
  const signal=pulse.map((x,i)=>Math.max(0,x-.36-(pulse[i-2]||0)*.26))
  const corr=new Float64Array(680)
  for(let d=24;d<corr.length;d++){
    let sum=0
    for(let i=d;i<signal.length;i++) sum+=signal[i]*signal[i-d]
    corr[d]=sum
  }
  const sample=d=>{
    const i=Math.floor(d),f=d-i
    return (1-f)*(corr[i]*2+corr[i-1]+corr[i+1])+f*(corr[i+1]*2+corr[i]+corr[i+2])
  }
  let period=0,best=0
  for(let step=480;step<=1312;step++){
    const p=step/16
    const score=(sample(p)+.85*sample(2*p)+.48*sample(3*p)+.72*sample(4*p)+.48*sample(8*p))
      *(1-.0018*Math.abs(p-46))
    if(score>best){best=score; period=p}
  }
  if(!best) throw Error('没有检测到清晰节拍')
  // Search phase and sub-frame tempo over the full recording.
  let phase=0, strength=-1, base=period
  for(let delta=-48;delta<=48;delta++){
    const p=base+delta/64
    const bins=new Float64Array(Math.round(p))
    for(let i=0;i<signal.length;i++) bins[Math.round(i%p)%bins.length]+=signal[i]
    const at=i=>bins[(i+bins.length)%bins.length]
    for(let j=0;j<bins.length;j++){
      const s=(at(j)*3+2*(at(j-1)+at(j+1))+at(j-2)+at(j+2))*p
      if(s>strength){phase=j;period=p;strength=s}
    }
  }
  // Follow small local tempo changes with a continuous beat path.
  const frames=[]
  let drift=0
  for(let t=phase;t<signal.length;t+=period){
    let best=-1,move=0
    for(let d=-5;d<=5;d++){
      let s=-.13*d*d-.16*Math.min(25,(drift+d)**2)
      for(let k=-3;k<=3;k++){
        const i=Math.round(t+drift+d+period*k)
        s+=(signal[i]||0)+.5*((signal[i-1]||0)+(signal[i+1]||0))
      }
      if(s>best){best=s;move=d}
    }
    drift+=move*.65
    frames.push(t+drift)
  }
  return {bpm:6000/period,beatSec:period/fps,firstBeatSec:Math.max(0,frames[0]/fps),frames}
}
