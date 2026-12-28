import {Group,Box3,Vector3,AnimationMixer,PointLight} from 'three'
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js'

const entry=(id,label,height,color,tempo,tilt,turn,yaw=0)=>({
 id,label,height,color,tempo,tilt,turn,yaw,material:'original',
 path:id==='minato-penguin'?'/characters/minato-penguin.glb':'/models/'+id+'.glb',
 clip:id==='frog'?0:null
})
export const cast=[
 entry('minato-penguin','企鹅 · 冷面',2,0x71eaff,1,.045,.02),
 entry('thanos','灭霸 · 害羞',2,0xff80cc,1,.14,.32),
 entry('rocket','浣熊 · 养生',1.65,0xffbe68,.5,.08,.07,-Math.PI/2),
 entry('frog','奶蛙 · 绅士',1.7,0xb7fff0,2/3,.09,.18),
 entry('matina','Matina · 战神',2,0xff405d,2,.26,.08)
]
export function pose(c,state,phase,high,quiet){
 const a=phase*Math.PI*2*c.tempo
 const wave=Math.sin(a), up=(1-Math.cos(a))/2
 const {id,tilt,turn}=c
 let x=0,y=0,z=0,lift=0,s=0
 switch(state){
 case 'select': y=turn*wave; z=tilt*.5; break
 case 'intro': x=tilt*up; s=-.04*up;break
 case 'idle': x=tilt*.35*up;break
 case 'hit': x=tilt*1.3; s=-.06*up;lift=id==='thanos'?.1*up:0; break
 case 'miss':
   if(id==='frog') x=.42
   else if(id==='rocket') z=.19
   else {s=-tilt*.7;x=tilt;z=tilt*Math.sin(a*4)}
   break
 case 'chorus':
   x=tilt*up;z=tilt*wave
   y=id==='thanos'?Math.PI*2*(phase%8)/8:turn*wave
   lift=(id==='matina'?.19:.06)*up
   break
 case 'result':
   if(id==='frog'){x=high?.5*up:0;z=high?0:.12*wave}
   if(id==='rocket'){x=high?.13*up:.16;s=high?.025*wave:-.09}
   if(id==='thanos'){lift=(high?.32:.07)*up;x=high?-.1:.25;z=.09*wave}
   if(id==='matina'){x=high?-.22:.3*wave;lift=high?.24*up:0;z=high?0:.17*wave}
   if(id==='minato-penguin') x=high?-.08:.03*up
 }
 const k=quiet?.12:1
 return [x*k,quiet?0:y,z*k,lift*k,1+s*k]
}
export function mountCast(parent,penguin,blade){
 const picker=document.querySelector('#actor')
 const root=new Group(), light=new PointLight(0xffffff,0,4)
 light.position.set(.5,1.6,1.4)
 parent.add(root,light)
 root.add(penguin)
 const cache=new Map()
 function measure(model){
   model.updateMatrixWorld(true)
   const box=new Box3().setFromObject(model,true)
   let meshes=0,skin=0,textured=0
   model.traverse(o=>{if(o.isMesh){meshes++;if(o.isSkinnedMesh)skin++;if(o.material.map?.image)textured++}})
   return {size:box.getSize(new Vector3()).toArray(),floor:box.min.y,meshes,skin,textured}
 }
 cache.set(cast[0].id,{model:penguin,info:measure(penguin)})
 let current=cast[0], elapsed=0, pulse='',left=0, state='select'
 async function load(c){
   const {scene,animations}=await new GLTFLoader().loadAsync(c.path)
   const model=new Group()
   model.add(scene)
   scene.rotation.y+=c.yaw
   const box=new Box3().setFromObject(scene,true), center=box.getCenter(new Vector3())
   const size=box.getSize(new Vector3())
   const scale=Math.min(c.height/size.y,2.6/size.x)
   if(!Number.isFinite(scale)||scale<=0) throw Error('模型尺寸无效')
   model.scale.setScalar(scale)
   scene.position.sub(new Vector3(center.x,box.min.y,center.z))
   const info={...measure(model),clips:animations.map(a=>a.name),scale}
   if(!info.textured||Math.abs(info.floor)>.01) throw Error('贴图或接地校验失败')
   const mixer=new AnimationMixer(scene)
   if(animations[c.clip]) mixer.clipAction(animations[c.clip]).play()
   const arms=['Bip001-L-Forearm_016','Bip001-R-Forearm_035'].map(n=>scene.getObjectByName(n))
   const rest=arms.map(o=>o?.quaternion.clone())
   return {model,info,mixer,arms,rest}
 }
 cast.forEach(c=>picker.add(new Option(c.label,c.id)))
 picker.disabled=false
 picker.onchange=async()=>{
   const c=cast[picker.selectedIndex]
   picker.disabled=true
   try{
     if(!cache.has(c.id)) cache.set(c.id,await load(c))
     root.remove(cache.get(current.id).model)
     root.add(cache.get(c.id).model)
     current=c
     elapsed=left=0
     light.color.setHex(c.color)
     document.querySelector('#actor-status').textContent=''
   }catch(e){
     picker.value=current.id
     document.querySelector('#actor-status').textContent=e.message
   }finally{picker.disabled=false}
 }
 return {
   react(grade){pulse=['MISS','BAD'].includes(grade)?'miss':'hit'; left=pulse==='miss'?.42:.2},
   draw(dt,mode,beat,hot,score,quiet,dim){
     const item=cache.get(current.id)
     elapsed+=dt
     const active=['fight','countdown','paused'].includes(mode)
     state=mode==='end'?'result':!active?'select':beat<1?'intro':left>0?pulse:hot?'chorus':'idle'
     if(!active)left=0
     const phase=active?beat:elapsed
     // Keep the chorus turn continuous through a stream of hits.
     const layer=hot && state==='hit'
     const [x,y,z,h,s]=pose(current,layer?'chorus':state,phase,score>=800000,quiet)
     const accent=layer&&!quiet?.07*left/.2:0
     root.rotation.set(x+accent,y,z)
     root.position.y=h
     root.scale.set(1/Math.sqrt(s),s,1/Math.sqrt(s))
     item.mixer?.update(dt*(quiet?.15:1))
     if(current.id==='rocket') item.arms.forEach((arm,i)=>{
       if(!arm) return
       arm.quaternion.copy(item.rest[i])
       if(state==='result'&&score>=800000){
         arm.rotateZ((i?-1:1)*(quiet?.04:.32)*(.6+.4*Math.sin(elapsed*7)))
       }
     })
     light.intensity=dim||current===cast[0]?0:state==='chorus'?1.2:state==='hit'?.8:.35
     blade.visible=current===cast[0]
     left=Math.max(0,left-dt)
   },
   info:()=>({id:current.id,state,...cache.get(current.id).info})
 }
}
