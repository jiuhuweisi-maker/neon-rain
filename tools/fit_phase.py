"""Fit local phase drift from 200 Hz nonnegative transient strength.
Returns an inspectable grid proposal only. No audio retiming or cut decisions.
"""
import numpy as np
from scipy.ndimage import gaussian_filter1d

def fit(f, bpm, offset, until):
    period=60/bpm
    strength=gaussian_filter1d(.55*f[2]+.45*f[3],2)
    def sample(t):
        return np.interp(t*200,np.arange(len(strength)),strength)
    # Local maxima compete with a smoothness cost. Avoid jumping to the
    # neighbouring eighth when a syncopation dominates an individual bar.
    beats=np.arange(0,round(until/period)+1,4)
    offsets=np.arange(-.35,.351,.005)
    change=offsets[:,None]-offsets[None,:]
    penalty=(change/.034)**2
    penalty[np.abs(change)>period*4*.028]=np.inf
    scores=-.25*(offsets/.12)**2
    trace=[]
    for b in beats:
        block=b+np.arange(-4,5)
        times=offset+period*block
        t=times[(times>=0)&(times<until)]
        y=sample(t[:,None]+offsets).mean(0)
        options=scores[:,None]-penalty
        trace.append(options.argmax(0))
        scores=options.max(0)+np.log1p(y/max(.01,y.mean()))-.03*(offsets/.13)**2
    j=scores.argmax()
    path=[]
    for parents in reversed(trace):
        path.append(offsets[j])
        j=parents[j]
    line=offset+beats*period+np.array(path[::-1])
    step=np.polyfit(beats,line,1)[0]
    origin=float(line[0])
    correction=np.rint((line-origin-step*beats)*1000).astype(int)
    return 60/step,origin,list(zip(beats.tolist(),correction.tolist()))

def residual(f, bpm, origin, anchors, count):
    x=gaussian_filter1d(f,2)
    b=np.arange(count)
    grid=origin+b*60/bpm+np.interp(b,*np.array(anchors).T)/1000
    shifts=np.arange(-.15,.151,.005)
    levels=np.interp((grid[:,None]+shifts)*200,np.arange(len(x)),x)
    rows=[levels[i:i+16].mean(0) for i in range(0,count-11,8)]
    return [(round(shifts[row.argmax()]*1000),round(float(row.max()/max(.01,row.mean())),2)) for row in rows]

def review_structure(power, start, end, bpm):
    """Measure spectral repetition and boundary contrast. 40 Hz band power.
    The middle band is not an isolated voice. Return aggregates only.
    """
    step=60/bpm
    width=int(round(4*step*40))
    def db(t,span):
        i=int(round(t*40))
        block=power[max(i,0):i+span]
        return 10*np.log10(1e-10+np.array([block[:,:10].sum(1).mean(),block[:,10:40].sum(1).mean()]))
    contrast=db(end,width)-db(end-width/40,width)
    # Compare short half-beat spectral patches using a centered cosine,
    # excluding near-neighbours. Report no time/lane sequences.
    y=np.log1p(power[:,10:48])
    y=(y-np.mean(y,0))/(np.std(y,0)+1e-7)
    stride=step/2
    edges=np.rint(np.arange(0,len(y)/40,stride)*40).astype(int)
    z=np.add.reduceat(y,edges,0)
    z=z/(np.linalg.norm(z,axis=1,keepdims=True)+1e-8)
    sim=z@z.T
    scores=[]
    for t in np.arange(start,end-step*7.9,step*4):
        i=round(t/stride)
        values=sum(sim[i+k,k:len(z)-16+k] for k in range(16))/16
        values[max(0,i-23):i+24]=-1
        scores.append(values.max())
    return np.round(contrast,1).tolist(),round(float(np.median(scores)),2)

def extract(path):
 import subprocess
 from scipy import ndimage
 x=np.frombuffer(subprocess.check_output(['ffmpeg','-v','error','-protocol_whitelist','file','-f','mp3','-i',str(path),'-ac','1','-ar','12000','-f','f32le','-']),dtype='<f4')
 frames=np.lib.stride_tricks.sliding_window_view(np.pad(x,512),1024)[::60]
 segments=[]
 window=np.hanning(1024).astype('f')
 for i in range(0,len(frames),1024):
  p=np.abs(np.fft.rfft(frames[i:i+1024]*window))**2
  bins=np.unique(np.round(np.geomspace(3,510,86)).astype(int))
  segments.append(np.add.reduceat(p,bins,axis=1))
 p=np.vstack(segments)
 z=np.log1p(p*1.8)
 d=np.maximum(0,z-np.roll(z,3,axis=0))
 d[:3]=0
 feats=[]
 for a,b in [(0,10),(10,32),(32,len(bins)),(0,len(bins))]:
  f=d[:,a:b].mean(1)
  f=np.maximum(0,f-ndimage.uniform_filter1d(f,61)*.9)
  f=f/np.maximum(ndimage.uniform_filter1d(f,401),max(1e-8,np.mean(f)*.7))
  feats.append(f)
 f=np.array(feats); f[-1]=.4*f[-1]+.3*f[0]+.3*f[2]
 return f,p[::5],len(x)/12000

if __name__ == '__main__':
    import argparse
    import json
    from pathlib import Path
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('file',type=Path)
    for key in ('bpm','offset','start','end'):
        parser.add_argument(key,type=float)
    args=parser.parse_args()
    if not args.file.is_file() or not 40<=args.bpm<=300 or not 0<=args.offset<60/args.bpm:
        parser.error('Expect a local MP3, BPM and beat phase in seconds')
    f,p,duration=extract(args.file.resolve())
    if not 0<=args.start<args.end-10 or not 60<args.end<duration:
        parser.error('Review candidate bounds before analysis')
    bpm,origin,anchors=fit(f,args.bpm,args.offset,args.end)
    count=round((args.end-origin-anchors[-1][1]/1000)*bpm/60)
    high,mix=[residual(signal,bpm,origin,anchors,count) for signal in f[[2,3]]]
    suspect=[i*8 for i,((a,_),(b,_)) in enumerate(zip(high,mix)) if min(abs(a),abs(b))>25]
    delta,similarity=review_structure(p,args.start,args.end,bpm)
    print(json.dumps(dict(bpm=bpm,firstBeatSec=origin,phaseMs=anchors,
                          reviewFromBeats=suspect,contrastDB=delta,similarity=similarity,
                          previewOnly=True),allow_nan=False))
