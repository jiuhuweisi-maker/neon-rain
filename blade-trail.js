import * as T from 'three'

// One blade ribbon, sampled in world space. Store only the last 120 ms;
// taper both width and radiance so a direction change cannot leave a flat fan.
export function bladeTrail(scene, blade, grip) {
  const size=16, positions=new T.BufferAttribute(new Float32Array(size*6),3)
  const colors=new T.BufferAttribute(new Float32Array(size*6),3)
  const geo=new T.BufferGeometry(), indices=[]
  for(let i=0;i<size-1;i++){
    const a=2*i
    indices.push(a,a+1,a+2,a+1,a+3,a+2)
  }
  geo.setIndex(indices)
  geo.setAttribute('position',positions.setUsage(T.DynamicDrawUsage))
  geo.setAttribute('color',colors.setUsage(T.DynamicDrawUsage))
  const mat=new T.MeshBasicMaterial({vertexColors:true,transparent:true,depthTest:false,depthWrite:false,
    side:T.DoubleSide,blending:T.AdditiveBlending})
  mat.forceSinglePass=true
  const strip=new T.Mesh(geo,mat)
  strip.frustumCulled=false
  strip.renderOrder=26
  strip.visible=false
  scene.add(strip)
  const tip=new T.Vector3(-1.85,.27,.56), color=new T.Color()
  const samples=Array.from({length:size},()=>({t:0,end:new T.Vector3(),base:new T.Vector3()}))
  let head=0, count=0, now=0
  return (dt,active,power,tint,width=1)=>{
    if(!active || power<.015){count=0;strip.visible=false;return}
    if(!dt)return
    now+=dt
    blade.updateWorldMatrix(true,false)
    const previous=samples[head]
    head=(head+1)%size
    const next=samples[head]
    next.end.copy(tip).applyMatrix4(blade.matrixWorld)
    next.base.copy(grip).applyMatrix4(blade.matrixWorld)
    if(count && previous.base.distanceToSquared(next.base)>.65) count=0
    next.t=now
    count=Math.min(count+1,size)
    color.setHex(tint)
    for(let i=0;i<count;i++){
      const sample=samples[(head-i+size)%size]
      const fade=1-(now-sample.t)/(.08+.055*power)
      if(fade<=0){count=i;break}
      const {base,end}=sample, w=(.22+.31*power)*fade*width
      positions.setXYZ(i*2,end.x,end.y,end.z)
      positions.setXYZ(i*2+1,end.x+(base.x-end.x)*w,end.y+(base.y-end.y)*w,end.z+(base.z-end.z)*w)
      const k=fade*fade*power*1.25
      colors.setXYZ(i*2,(color.r+.42)*k,(color.g+.42)*k,(color.b+.42)*k)
      colors.setXYZ(i*2+1,.06*k*color.r,.06*k*color.g,.06*k*color.b)
    }
    positions.needsUpdate=colors.needsUpdate=true
    geo.setDrawRange(0,(count-1)*6)
    strip.visible=count>1
  }
}
