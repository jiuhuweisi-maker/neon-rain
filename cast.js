import {bindRig,weapon,hearts} from './combat.js'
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
 entry('matina','Matina · 战神',2,0xff405d,2,.26,.08,Math.PI)
]
// Pitch, yaw, roll, lift, vertical scale. Beats drive ambience, while
// attacks, entrance and result use independent, interruptible local clocks.
export function pose(c,state,phase,high,quiet,age=phase){
 const a=phase*Math.PI*2*c.tempo, w=Math.sin(a), u=.5-.5*Math.cos(a)
 const ease=Math.min(1,Math.max(0,age*1.6))
 const arrive=Math.sin(Math.PI*ease)
 const win=high?1:.6
 let x=0,y=0,z=0,h=0,s=1
 switch(c.id){
 case 'minato-penguin':
   x=-.055+.014*w; s+=.012*u
   if(state==='select') y=.16*w-.32*arrive
   if(state==='intro'){y=.6*arrive;x+=.16*arrive}
   if(state==='chorus') {y=.13*w;z=.055*w}
   if(state==='miss') {x=.16;z=-.1}
   if(state==='result') {y=2.79*ease;x=-.12*win}
   break
 case 'thanos':
   y=.19*w; z=.068*w; x=.095+.055*u; s+=.04*w
   if(state==='select') {y*=1.7;z*=1.5}
   if(state==='intro'){s-=.15*arrive;x+=.2*arrive}
   if(state==='chorus'){s+=.06*w;z+=.07*w}
   if(state==='miss'){x=.28;s=.79;z=.13*w}
   if(state==='result'){x=.23-.13*win;s+=.1*win*w;y=.38*w}
   break
 case 'rocket':
   x=.045+.03*u; y=.055*w; s+=.016*w
   if(state==='select'){y=.24*w;z=-.055}
   if(state==='intro'){y=-.34*arrive;h=.05*arrive}
   if(state==='chorus'){y=.17*w;z=.045*w}
   if(state==='miss') z=.14
   if(state==='result'){y=-.42*ease;x=.12*win;z=.04*w}
   break
 case 'frog':
   x=.023*u; y=.045*w; s+=.014*w
   if(state==='select') {x=.15*u;y=.24*w}
   if(state==='intro') x=.38*arrive
   if(state==='miss') {x=.32;z=.06}
   if(state==='chorus'){y=.19*w;x=.08*u}
   if(state==='result') x=.54*win*Math.sin(Math.PI*Math.min(1,age*.66))+.08
   break
 case 'matina':
   x=.055*w; z=.05*w; s+=.028*w
   if(state==='select'){y=.31*w;x-=.14*arrive}
   if(state==='intro'){x=.38*arrive;s-=.13*arrive}
   if(state==='chorus'){x=.29*w;z=.13*w;s+=.055*w}
   if(state==='miss'){x=-.24;z=.19}
   if(state==='result'){x=-.25*win*ease;z=.2*ease;y=-.42*ease;s+=.08*arrive}
 }
 const k=quiet?.12:1
 return [x*k,quiet?0:y,z*k,h*k,1+(s-1)*k]
}
const strength={'minato-penguin':.12,thanos:.24,rocket:.085,frog:.15,matina:.35}
export function mountCast(parent,penguin,blade,grip){
 const blush=hearts(parent)
 const picker=document.querySelector('#actor')
 const root=new Group(), light=new PointLight(0xffffff,0,4)
 light.position.set(.5,1.6,1.4)
 const sword=weapon(parent,blade,grip,root)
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
 cache.set(cast[0].id,{model:penguin,info:measure(penguin),rig:bindRig(penguin)})
 let current=cast[0],elapsed=0,state='select',modeBefore='',kind='',age=1,side=1,lastPair=null,width=1
 function reset(){
   elapsed=0;age=1;kind='';side=1;lastPair=null;width=1
   root.rotation.set(0,0,0)
   root.position.y=0
   root.scale.setScalar(1)
   sword.reset()
   blush(false,0)
   light.intensity=0
   cache.get(current.id).mixer?.setTime(0)
   cache.get(current.id).rig?.reset?.()
 }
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
   const clip=animations[c.clip] ?? animations.find(a=>/idle/i.test(a.name)) ?? animations[0]
   if(clip) mixer.clipAction(clip).play()
   return {model,info,mixer,rig:bindRig(model,mixer,!info.skin)}
 }
 const showSelection=c=>{
   picker.dataset.current=c.id
   for(const btn of picker.children)btn.setAttribute('aria-pressed',String(btn.dataset.actor===c.id))
   document.querySelector('#actor-name').textContent=c.label
 }
 for(const c of cast){
   const btn=document.createElement('button')
   btn.dataset.actor=c.id
   btn.setAttribute('aria-label',c.label)
   btn.style.setProperty('--tone','#'+c.color.toString(16).padStart(6,'0'))
   btn.innerHTML='<img alt="" src="/portraits/'+c.id+'.webp">'
   btn.onclick=()=>choose(c)
   picker.append(btn)
 }
 showSelection(current)
 picker.disabled=false
 let switching=false
 async function choose(c){
   if(current===c||switching)return
   switching=true
   document.querySelector('#launch').disabled=true
   picker.disabled=true
   document.querySelector('#actor-status').textContent='载入中…'
   try{
     if(!cache.has(c.id)) cache.set(c.id,await load(c))
     if(!document.body.classList.contains('reduce-motion')){
       const canvas=document.querySelector('#stage canvas')
       await canvas.animate([{opacity:1},{opacity:.72}],{duration:95}).finished
       canvas.animate([{opacity:.72},{opacity:1}],{duration:220})
     }
     root.remove(cache.get(current.id).model)
     root.add(cache.get(c.id).model)
     current=c
     showSelection(c)
     reset()
     light.color.setHex(c.color)
     document.querySelector('#actor-status').textContent=''
   }catch(e){
     showSelection(current)
     document.querySelector('#actor-status').textContent=e.message
   }finally{
     switching=false
     picker.disabled=false
     document.querySelector('#launch').disabled=document.querySelector('#catalog').disabled
   }
 }
 return {
   reset,
   get id(){return current.id},
   get width(){return width},
   swing(moveKind='tap'){
     kind=moveKind
     side=sword.start(kind)
     age=0
   },
   react(grade,n){
     if(grade==='MISS'||grade==='BAD'){
       kind='miss';age=0
       return
     }
     if(n.chordCount===2){
       if(lastPair===n.at && (kind==='flick'||n.type!=='flick'))return
       lastPair=n.at
     }
     kind=n.type==='flick'?'flick':n.chordCount===2?'chord':'tap'
     side=sword.start(kind)
     age=0
   },
   draw(dt,mode,beat,hot,score,quiet,dim,lift=0,chop=0){
     const item=cache.get(current.id)
     if(mode==='paused'||mode==='countdown')return
     if(mode!==modeBefore){
       if(mode!=='fight')reset()
       modeBefore=mode
     }
     elapsed+=dt
     age+=dt
     const playing=mode==='fight', miss=kind==='miss'
     const heavy=kind==='chord', air=kind==='flick'
     const span=miss?.34:heavy?.27:air?.28:.19
     const t=Math.min(1,age/span)
     state=mode==='end'?'result':!playing?'select':miss&&t<1?'miss':elapsed<.63&&beat<3?'intro':hot?'chorus':'idle'
     const [x,y,z,h,s]=pose(current,state,playing?beat:elapsed,score>=800000,quiet,elapsed)
     const k=quiet?.12:1
     // Brief impact hold on the actor only. Never touch song, input or track time.
     const stop=heavy?.033:air?.018:0
     const cutAge=age-Math.min(stop,Math.max(0,age-.06))
     const punch=miss?0:k*(heavy?1.5:1)*Math.sin(Math.PI*Math.sqrt(Math.min(1,cutAge/span)))
     const id=current.id
     const wind=(id==='matina'||id==='thanos')?Math.sin(Math.min(1,t*4)*Math.PI)*k:0
     const force=strength[id]*(punch-(id==='matina'?1.46:.65)*wind)
     // Local jump accents layer over the shared ballistic root. Following
     // taps interrupt the cut, but cannot restart the flight clock.
     const jumpAccent=k*(lift-chop)
     const pitch=id==='matina'?-.24*jumpAccent:id==='rocket'?-.025*jumpAccent:
       id==='frog'?-.13*jumpAccent:id==='thanos'?.13*jumpAccent:-.08*jumpAccent
     const twist=id==='frog'?1.55:id==='rocket'?.55:1.12
     const squash=s-(id==='thanos'?.115:.035)*punch+(id==='thanos'?.12:0)*jumpAccent
     const follow=1-Math.exp(-dt*32)
     root.rotation.x+=(x+force+pitch-root.rotation.x)*follow
     root.rotation.y+=(y+side*force*twist-root.rotation.y)*follow
     root.rotation.z+=(z+side*.46*force-root.rotation.z)*follow
     const sy=root.scale.y+(squash-root.scale.y)*follow
     root.scale.set(1/Math.sqrt(sy),sy,1/Math.sqrt(sy))
     const wave=id==='rocket'&&state==='result'?k*(.55+.31*Math.sin(elapsed*6)):0
     item.rig.update(dt*(quiet?.15:1),side*punch,id==='frog'?.11*punch:-.05*punch,wave)
     root.position.y=h+(item.rig.support?.(root,parent)??0)
     root.updateMatrix()
     sword.draw(current,item.rig.hand,kind,age,quiet,lift,chop,punch)
     width=t<1&&heavy?1.7:t<1&&air?1.4:1
     blush(id==='thanos'&&!quiet&&!dim&&(!playing||hot||miss&&t<1),elapsed)
     light.intensity=dim?0:.22+(hot?.7:0)+punch*.65+(id==='matina'&&state==='result'?1.7:0)
   },
   info:()=>({id:current.id,state,action:age<.28?kind:'',width,ground:root.position.y,...cache.get(current.id).info})
 }
}
